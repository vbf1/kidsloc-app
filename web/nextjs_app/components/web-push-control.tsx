'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type Props = { companyId: string; basePath: string };
type NoticeState = 'checking' | 'needed' | 'subscribed' | 'blocked' | 'unsupported';

function decodeVapidKey(value: string): Uint8Array {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), milliseconds);
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (error) => { window.clearTimeout(timer); reject(error); },
    );
  });
}

function waitForServiceWorker(registration: ServiceWorkerRegistration): Promise<ServiceWorker> {
  const active = registration.active;
  if (active?.state === 'activated') return Promise.resolve(active);

  const worker = registration.installing ?? registration.waiting ?? active;
  if (!worker) return Promise.reject(new Error('O service worker não iniciou. Atualize a página e tente novamente.'));

  return withTimeout(new Promise<ServiceWorker>((resolve, reject) => {
    const checkState = () => {
      if (worker.state === 'activated') {
        worker.removeEventListener('statechange', checkState);
        resolve(worker);
      } else if (worker.state === 'redundant') {
        worker.removeEventListener('statechange', checkState);
        reject(new Error('O service worker não conseguiu iniciar. Atualize a página e tente novamente.'));
      }
    };
    worker.addEventListener('statechange', checkState);
    checkState();
  }), 15000, 'O service worker demorou para iniciar. Confira sua conexão e tente novamente.');
}

export function WebPushControl({ companyId, basePath }: Props) {
  const [noticeState, setNoticeState] = useState<NoticeState>(() =>
    typeof window === 'undefined' || !('Notification' in window) ||
    !('serviceWorker' in navigator) || !('PushManager' in window)
      ? 'unsupported'
      : 'checking',
  );
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window) ||
      !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    let active = true;
    void (async () => {
      try {
        const registration = await withTimeout(
          navigator.serviceWorker.getRegistration(`${basePath}/`),
          8000,
          'Não foi possível consultar o service worker.',
        );
        const subscription = await withTimeout(
          registration?.pushManager.getSubscription() ?? Promise.resolve(null),
          8000,
          'A consulta à assinatura de notificações demorou demais.',
        );
        if (!active) return;
        if (subscription) setNoticeState('subscribed');
        else if (Notification.permission === 'denied') setNoticeState('blocked');
        else setNoticeState('needed');
      } catch {
        if (active) setNoticeState(Notification.permission === 'denied' ? 'blocked' : 'needed');
      }
    })();
    return () => { active = false; };
  }, [basePath]);

  async function enable() {
    if (!supabase || busy) return;
    setBusy(true);
    setStage('Aguardando permissão do navegador…');
    setMessage('');
    try {
      if (!window.isSecureContext) throw new Error('As notificações exigem uma conexão segura HTTPS.');
      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await withTimeout(
          Notification.requestPermission(),
          30000,
          'A solicitação de permissão não foi respondida. Tente novamente e aceite no navegador.',
        );
      }
      if (permission !== 'granted') {
        setNoticeState(permission === 'denied' ? 'blocked' : 'needed');
        throw new Error('Permissão de notificação não concedida no navegador.');
      }

      setStage('Preparando notificações…');
      const registration = await withTimeout(
        navigator.serviceWorker.register(`${basePath}/sw.js`, { scope: `${basePath}/` }),
        12000,
        'O navegador demorou para registrar o service worker. Verifique a conexão e tente novamente.',
      );
      await waitForServiceWorker(registration);

      setStage('Obtendo configuração segura…');
      const { data: keyData, error: keyError } = await withTimeout(
        supabase.functions.invoke('send-employee-push', {
          body: { action: 'public_key', company_id: companyId },
        }),
        15000,
        'O servidor de notificações não respondeu. Tente novamente em alguns instantes.',
      );
      if (keyError) throw keyError;
      if (!keyData?.publicKey) throw new Error('O servidor não retornou a chave de notificações.');

      setStage('Inscrevendo este aparelho…');
      let subscription = await withTimeout(
        registration.pushManager.getSubscription(),
        10000,
        'A consulta da assinatura demorou demais.',
      );
      if (!subscription) {
        subscription = await withTimeout(
          registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: decodeVapidKey(keyData.publicKey) as BufferSource,
          }),
          15000,
          'O navegador não concluiu a inscrição para notificações. Confira as permissões do site.',
        );
      }

      setStage('Salvando ativação…');
      const { error: saveError } = await withTimeout(
        supabase.functions.invoke('send-employee-push', {
          body: { action: 'subscribe', company_id: companyId, subscription: subscription.toJSON() },
        }),
        15000,
        'A inscrição foi criada no aparelho, mas o servidor demorou para salvá-la. Toque em ativar novamente.',
      );
      if (saveError) throw saveError;
      setNoticeState('subscribed');
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível ativar as notificações.');
    } finally {
      setBusy(false);
      setStage('');
    }
  }

  if (noticeState === 'checking' || noticeState === 'subscribed' || noticeState === 'unsupported') return null;

  return (
    <section aria-label="Ativar notificações" className="mb-5 flex flex-col gap-3 rounded-2xl border border-purple-200 bg-purple-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-[#58339d]">Ative as notificações do KidsLoc</p>
        <p className="mt-1 text-sm leading-5 text-purple-900/80">
          {noticeState === 'blocked'
            ? 'As notificações estão bloqueadas no navegador. Para recebê-las, permita notificações nas configurações do site.'
            : 'Receba avisos importantes sobre eventos e atividades da sua empresa, mesmo quando não estiver com o aplicativo aberto.'}
        </p>
        {busy && stage && <p role="status" className="mt-2 text-xs text-purple-800">{stage}</p>}
        {message && <p role="status" className="mt-2 text-xs text-red-700">{message}</p>}
      </div>
      {noticeState === 'needed' && (
        <button type="button" onClick={() => void enable()} disabled={busy}
          className="shrink-0 rounded-xl bg-[#7046c4] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#5e37aa] disabled:cursor-wait disabled:opacity-60">
          {busy ? 'Ativando…' : 'Ativar notificações'}
        </button>
      )}
    </section>
  );
}
