import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RentalForm } from '../components/rental-form';
import { EMPTY_RENTAL, type RentalCustomer, type RentalProduct } from '../lib/rentals';

afterEach(() => { cleanup(); window.localStorage.clear(); });

const customers: RentalCustomer[] = [
  { id: 'customer-1', name: 'Ana Souza', phone: '31999990000', address: 'Rua das Flores, 123', neighborhood: 'Centro', city_state: 'Contagem/MG', zip: '32000000' },
];
const products: RentalProduct[] = [
  {
    id: 'toy-1', name: 'Cama Elástica', item_type: 'toy', inventory_mode: 'quantity',
    total_quantity: 2, daily_price: 100, event_price: null,
  },
  {
    id: 'machine-1', name: 'Máquina de Pipoca', item_type: 'machine', inventory_mode: 'quantity',
    total_quantity: 1, daily_price: 0, event_price: 300,
  },
  {
    id: 'service-1', name: 'Frete', item_type: 'service', inventory_mode: 'quantity',
    total_quantity: 0, daily_price: 0, event_price: 0,
  },
];
const members = [{ user_id: 'member-1', full_name: 'Responsável', role: 'owner' }];

function fillRequiredFields() {
  fireEvent.click(screen.getByRole('button', { name: 'Selecione um cliente' }));
  fireEvent.click(screen.getByRole('option', { name: /Ana Souza/ }));
  fireEvent.change(screen.getByLabelText('Data inicial *'), { target: { value: '2027-11-26' } });
  fireEvent.change(screen.getByLabelText('Data final *'), { target: { value: '2027-11-27' } });
  fireEvent.change(screen.getAllByLabelText('Hora')[0], { target: { value: '09' } });
  fireEvent.change(screen.getAllByLabelText('Minutos')[0], { target: { value: '00' } });
  fireEvent.change(screen.getAllByLabelText('Hora')[1], { target: { value: '18' } });
  fireEvent.change(screen.getAllByLabelText('Minutos')[1], { target: { value: '00' } });
}

describe('RentalForm', () => {
  it('submits a fixed-price combo with multiple items and a structured delivery address', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fillRequiredFields();
    fireEvent.click(screen.getByRole('radio', { name: /Combo \/ pacote fechado/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Retirada pelo cliente' }));
    fireEvent.click(screen.getByRole('option', { name: /Entrega no endereço/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Informar outro endereço/ }));
    fireEvent.change(screen.getByLabelText('Rua / Avenida (opcional)'), { target: { value: 'Rua das Flores' } });
    fireEvent.click(screen.getByRole('button', { name: 'Selecione brinquedo, máquina ou serviço' }));
    fireEvent.click(screen.getByRole('option', { name: /Cama Elástica/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    fireEvent.click(screen.getByRole('button', { name: 'Selecione brinquedo, máquina ou serviço' }));
    fireEvent.click(screen.getByRole('option', { name: /Máquina de Pipoca/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Valor total do combo/ }), { target: { value: '450,00' } });
    expect((screen.getByRole('textbox', { name: 'Valor do sinal (R$)' }) as HTMLInputElement).value).toBe('135,00');

    fireEvent.click(screen.getByRole('button', { name: 'Criar locação' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      delivery_method: 'delivery',
      delivery_address: 'Rua: Rua das Flores',
      total_amount: '450,00',
      items: [
        { product_id: 'toy-1', quantity: '1', unit_price: '0,00' },
        { product_id: 'machine-1', quantity: '1', unit_price: '0,00' },
      ],
    })));
  });

  it('prefills delivery address from the selected customer', async () => {
    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        onCancel={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Retirada pelo cliente' }));
    fireEvent.click(screen.getByRole('option', { name: /Entrega no endereço/ }));

    expect((screen.getByLabelText('Rua / Avenida (opcional)') as HTMLInputElement).value).toBe('Rua das Flores, 123');
    expect((screen.getByLabelText('Bairro') as HTMLInputElement).value).toBe('Centro');
    expect((screen.getByLabelText('Cidade') as HTMLInputElement).value).toBe('Contagem/MG');
    expect((screen.getByLabelText('CEP') as HTMLInputElement).value).toBe('32000-000');
    expect((screen.getByRole('radio', { name: /Usar endereço do cliente/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('allows creating a delivery rental without an address', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Retirada pelo cliente' }));
    fireEvent.click(screen.getByRole('option', { name: /Entrega no endereço/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Informar outro endereço/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Selecione brinquedo, máquina ou serviço' }));
    fireEvent.click(screen.getByRole('option', { name: /Cama Elástica/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    fireEvent.click(screen.getByRole('button', { name: 'Criar locação' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      delivery_method: 'delivery',
      delivery_address: '',
    })));
  });

  it('adds a variable-price service such as freight and includes its price in the rental total', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fillRequiredFields();
    fireEvent.click(screen.getByRole('button', { name: 'Selecione brinquedo, máquina ou serviço' }));
    fireEvent.click(screen.getByRole('option', { name: /Frete/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar item' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Preço unitário \(R\$\)/ }), { target: { value: '55,00' } });
    expect((screen.getByRole('textbox', { name: /Valor total da locação/ }) as HTMLInputElement).value).toBe('55,00');
    fireEvent.click(screen.getByRole('button', { name: 'Criar locação' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      total_amount: '55,00',
      items: [{ product_id: 'service-1', quantity: '1', unit_price: '55,00' }],
    })));
  });

  it('recognizes an existing combo while editing and preserves its fixed total', () => {
    render(
      <RentalForm
        initialValues={{
          ...EMPTY_RENTAL,
          customer_id: 'customer-1',
          start_date: '2026-11-20',
          end_date: '2026-11-20',
          start_time: '09:00',
          end_time: '18:00',
          delivery_method: 'delivery',
          delivery_address: '',
          total_amount: '450,00',
          items: [
            { product_id: 'toy-1', quantity: '1', unit_price: '0,00' },
            { product_id: 'machine-1', quantity: '1', unit_price: '0,00' },
          ],
        }}
        isEditing
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        onCancel={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect((screen.getByRole('radio', { name: /Combo \/ pacote fechado/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('textbox', { name: /Valor total do combo/ }) as HTMLInputElement).value).toBe('450,00');
    expect(screen.getAllByText('Incluído no combo')).toHaveLength(2);
  });
  it('automatically saves the in-progress rental draft while fields change', async () => {
    const draftKey = 'kidsloc:rental-draft:company-1:user-1:new';
    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        draftStorageKey={draftKey}
        onCancel={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => expect(window.localStorage.getItem(draftKey)).not.toBeNull());
    fireEvent.change(screen.getByLabelText('Data inicial *'), { target: { value: '2027-11-26' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retirada pelo cliente' }));
    fireEvent.click(screen.getByRole('option', { name: /Entrega no endereço/ }));
    fireEvent.change(screen.getByLabelText('Rua / Avenida (opcional)'), { target: { value: 'Rua das Flores' } });
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '123' } });

    await waitFor(() => {
      const draft = JSON.parse(window.localStorage.getItem(draftKey) || '{}');
      expect(draft.values.start_date).toBe('2027-11-26');
      expect(draft.values.delivery_method).toBe('delivery');
      expect(draft.addressParts.street).toBe('Rua das Flores');
      expect(draft.addressParts.number).toBe('123');
    });
  });

  it('restores saved rental details and pricing mode after the form is recreated', async () => {
    const draftKey = 'kidsloc:rental-draft:company-1:user-1:new';
    window.localStorage.setItem(draftKey, JSON.stringify({
      values: {
        ...EMPTY_RENTAL,
        customer_id: 'customer-1',
        start_date: '2027-11-26',
        end_date: '2027-11-27',
        start_time: '10:00',
        end_time: '16:00',
        delivery_method: 'delivery',
        total_amount: '450,00',
        deposit_percentage: '30',
        deposit_amount: '135,00',
        responsible_user_ids: ['member-1'],
        items: [{ product_id: 'toy-1', quantity: '1', unit_price: '0,00' }],
      },
      addressParts: {
        street: 'Rua das Flores',
        number: '123',
        complement: 'Casa',
        neighborhood: 'Centro',
        city: 'Contagem',
        state: 'MG',
        postal_code: '32000-000',
        reference: 'Portão azul',
      },
      pricingMode: 'combo',
    }));

    render(
      <RentalForm
        isEditing={false}
        saving={false}
        error=""
        customers={customers}
        products={products}
        members={members}
        currentUserId="member-1"
        draftStorageKey={draftKey}
        onCancel={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect((screen.getByLabelText('Data inicial *') as HTMLInputElement).value).toBe('2027-11-26');
      expect((screen.getByLabelText('Data final *') as HTMLInputElement).value).toBe('2027-11-27');
      expect((screen.getByLabelText('Rua / Avenida (opcional)') as HTMLInputElement).value).toBe('Rua das Flores');
      expect((screen.getByLabelText('Número') as HTMLInputElement).value).toBe('123');
      expect((screen.getByRole('radio', { name: /Combo \/ pacote fechado/ }) as HTMLInputElement).checked).toBe(true);
      expect((screen.getByRole('textbox', { name: /Valor total do combo/ }) as HTMLInputElement).value).toBe('450,00');
    });
  });

});
