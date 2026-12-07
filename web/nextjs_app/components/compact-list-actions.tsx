'use client';

type CompactListActionsProps = {
  searchOpen: boolean;
  onToggleSearch: () => void;
  onAdd: () => void;
  addLabel: string;
};

export function CompactListActions({ searchOpen, onToggleSearch, onAdd, addLabel }: CompactListActionsProps) {
  return (
    <div className="flex shrink-0 items-center gap-2" aria-label="Ações da lista">
      <button type="button" onClick={onToggleSearch} aria-label={searchOpen ? 'Fechar pesquisa' : 'Pesquisar'} aria-expanded={searchOpen}
        className="grid size-11 place-items-center rounded-xl border border-purple-100 bg-white text-[#6840bd] shadow-sm transition hover:border-purple-200 hover:bg-purple-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300">
        {searchOpen ? <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg> : <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>}
      </button>
      <button type="button" onClick={onAdd} aria-label={addLabel} title={addLabel}
        className="grid size-11 place-items-center rounded-xl bg-[#8054d8] text-white shadow-sm transition hover:bg-[#6e43c4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300 focus-visible:ring-offset-2">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  );
}
