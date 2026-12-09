// Edit panel for one remote button (and the three-card chooser for a new one). Works on a draft; nothing changes until "Save button".
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { COLORS, ICON_IDS, KIND_INFO, LABEL_MAX, MAX_MENU_ITEMS, RESERVED_KEYS, destList, defaultTarget, describe, kindShort, type ActionKind, type Dest, type MenuItem, type RemoteBtn } from './layout';
import { ICONS } from './icons';

const KINDS: ActionKind[] = ['go', 'tune', 'control'];

function Select({ label, value, options, onPick }: { label: string; value: string; options: Array<{ label: string; sub?: string; value: string }>; onPick: (v: string) => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (!open) return; const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', out, true); return () => document.removeEventListener('pointerdown', out, true); }, [open]);
  const cur = options.find((o) => o.value === value) ?? options[0];
  return (
    <div className="fr-sel" ref={ref}>
      <button type="button" className="fr-selbtn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${cur?.label ?? ''}`} onClick={() => setOpen((o) => !o)}><span>{cur?.label}</span><span aria-hidden>▾</span></button>
      {open && (
        <div className="fr-sellist" role="listbox" aria-label={label} onKeyDown={(e) => {
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')); const i = items.indexOf(document.activeElement as HTMLElement);
          if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        }}>
          {options.map((o, i) => <button key={o.value} type="button" role="option" aria-selected={o.value === value} autoFocus={i === 0 || o.value === value} onClick={() => { onPick(o.value); setOpen(false); }}><span>{o.label}</span>{o.sub && <small>{o.sub}</small>}</button>)}
        </div>
      )}
    </div>
  );
}
const opts = (l: Dest[]) => l.map((d) => ({ label: d.label, value: d.target }));

export interface EditorProps {
  mode: 'form' | 'chooser'; btn: RemoteBtn | null; layout: readonly RemoteBtn[];
  onChoose: (k: ActionKind) => void; onSave: (draft: RemoteBtn) => void; onRemove: () => void; onHide: () => void; onTest: (draft: RemoteBtn) => void; onClose: () => void;
}
export default function RemoteEditor({ mode, btn, layout, onChoose, onSave, onRemove, onHide, onTest, onClose }: EditorProps): ReactElement {
  const [draft, setDraft] = useState<RemoteBtn | null>(btn);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState<'remove' | 'hide' | null>(null);
  useEffect(() => { setDraft(btn ? JSON.parse(JSON.stringify(btn)) as RemoteBtn : null); setErr(''); setConfirm(null); }, [btn]);
  const set = (p: Partial<RemoteBtn>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const head = (t: string) => (<div className="fr-edhead"><h2>{t}</h2><button type="button" className="fr-hbtn" aria-label="Close the edit panel" onClick={onClose}>✕</button></div>);

  if (mode === 'chooser') return (
    <div className="fr-editor" role="region" aria-label="Add a button" onMouseDown={(e) => e.stopPropagation()}>
      {head('Add a button: what kind?')}
      <div className="fr-edbody">
        {KINDS.map((k) => <button key={k} type="button" className="fr-card" onClick={() => onChoose(k)}><b>{KIND_INFO[k].short} · {KIND_INFO[k].label}</b><span>{KIND_INFO[k].desc}</span></button>)}
      </div>
    </div>
  );
  if (!btn || !draft) return <div className="fr-editor" aria-hidden />;

  const system = btn.action === 'system';
  const k = draft.key.trim().toLowerCase();
  const keyWarn = !k ? '' : (RESERVED_KEYS as readonly string[]).includes(k) ? `"${k.toUpperCase()}" is used by the remote itself.` : !/^[a-z0-9]$/.test(k) ? 'One letter or digit.' : layout.find((b) => !b.hidden && b.id !== btn.id && b.key === k) ? `Already used by "${layout.find((b) => !b.hidden && b.id !== btn.id && b.key === k)?.label}".` : '';
  const setKind = (a: ActionKind) => { if (draft.action !== a) set({ action: a, target: defaultTarget(a), menuItems: undefined }); };
  const items: MenuItem[] = draft.menuItems ?? [];
  const setItems = (n: MenuItem[]) => set({ menuItems: n });
  const patchItem = (i: number, p: Partial<MenuItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...p } : it)));
  const save = () => {
    if (!draft.label.trim() || draft.label.trim().length > LABEL_MAX) { setErr(`The label needs 1 to ${LABEL_MAX} characters.`); return; }
    if (items.some((it) => !it.label.trim())) { setErr('Every menu item needs a label.'); return; }
    if (keyWarn) { setErr(keyWarn); return; }
    onSave({ ...draft, label: draft.label.trim(), key: k });
  };

  return (
    <div className="fr-editor" role="region" aria-label={`Edit ${btn.label}`} onMouseDown={(e) => e.stopPropagation()}>
      {head(system ? `System control: ${btn.label}` : `Edit [${kindShort(btn.action)}] ${btn.label}`)}
      <div className="fr-edbody">
        {system ? (
          <>
            <div className="fr-field"><span>What it does</span><div className="fr-ro">{describe(btn)}</div></div>
            <div className="fr-field"><span>Position and size</span><div className="fr-ro">Column {btn.col}, row {btn.row}, {btn.w}×{btn.h}. Drag it, or use Alt+Arrows.</div></div>
            <div className="fr-btnrow"><button type="button" className="fr-edbtn" onClick={() => onTest(btn)}>Test this button</button><button type="button" className="fr-edbtn fr-danger" onClick={() => setConfirm('hide')}>Hide</button></div>
            {confirm === 'hide' && <div className="fr-confirm" role="alertdialog" aria-label="Hide control"><p>Hide “{btn.label}”? Bring it back with Restore in the edit bar.</p><div className="fr-btnrow"><button type="button" className="fr-edbtn" onClick={() => setConfirm(null)}>Cancel</button><button type="button" className="fr-edbtn fr-danger" autoFocus onClick={onHide}>Hide it</button></div></div>}
          </>
        ) : (
          <>
            <label className="fr-field"><span>Label (max {LABEL_MAX})</span><input type="text" maxLength={LABEL_MAX} value={draft.label} onChange={(e) => set({ label: e.target.value })} /></label>
            <div className="fr-field"><span>Kind</span><Select label="Kind" value={draft.action} options={[...KINDS.map((a) => ({ label: `[${KIND_INFO[a].short}] ${KIND_INFO[a].label}`, value: a })), { label: `[MENU] ${KIND_INFO.menu.label}`, value: 'menu' }]} onPick={(v) => { if (v === 'menu') set({ action: 'menu', target: '', menuItems: items.length ? items : [] }); else setKind(v as ActionKind); }} /></div>
            {draft.action !== 'menu' && draft.action !== 'system' && <div className="fr-field"><span>{draft.action === 'go' ? 'Page' : draft.action === 'tune' ? 'Station' : 'Action'}</span><Select label="Destination" value={draft.target} options={opts(destList(draft.action))} onPick={(v) => set({ target: v })} /></div>}
            {draft.action === 'menu' && (
              <div className="fr-field"><span>Menu items (up to {MAX_MENU_ITEMS})</span>
                <div className="fr-mb">
                  {items.map((it, i) => (
                    <div key={i} className="fr-mbitem">
                      <div className="fr-btnrow">
                        <input type="text" aria-label={`Item ${i + 1} label`} maxLength={LABEL_MAX} value={it.label} onChange={(e) => patchItem(i, { label: e.target.value })} />
                        <button type="button" className="fr-edbtn fr-sm" aria-label="Move item up" disabled={i === 0} onClick={() => { const n = items.slice(); [n[i - 1], n[i]] = [n[i], n[i - 1]]; setItems(n); }}>▲</button>
                        <button type="button" className="fr-edbtn fr-sm" aria-label="Move item down" disabled={i === items.length - 1} onClick={() => { const n = items.slice(); [n[i + 1], n[i]] = [n[i], n[i + 1]]; setItems(n); }}>▼</button>
                        <button type="button" className="fr-edbtn fr-sm fr-danger" aria-label="Remove item" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
                      </div>
                      <div className="fr-btnrow">
                        <Select label={`Item ${i + 1} kind`} value={it.action} options={KINDS.map((a) => ({ label: KIND_INFO[a].short, value: a }))} onPick={(v) => patchItem(i, { action: v as ActionKind, target: defaultTarget(v as ActionKind) })} />
                        <Select label={`Item ${i + 1} destination`} value={it.target} options={opts(destList(it.action))} onPick={(v) => patchItem(i, { target: v })} />
                      </div>
                    </div>
                  ))}
                  {items.length < MAX_MENU_ITEMS && <button type="button" className="fr-edbtn" onClick={() => setItems([...items, { label: 'New item', action: 'go', target: 'home' }])}>+ Add menu item</button>}
                </div>
              </div>
            )}
            <div className="fr-field"><span>Colour</span><div className="fr-swrow" role="radiogroup" aria-label="Colour">{COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={draft.color === c} aria-label={c} className={`fr-sw fr-sw--${c}`} onClick={() => set({ color: c })} />)}</div></div>
            <div className="fr-field"><span>Icon</span><div className="fr-icgrid" role="radiogroup" aria-label="Icon">{ICON_IDS.map((ic) => <button key={ic} type="button" role="radio" aria-checked={draft.icon === ic} aria-label={`Icon ${ic}`} className="fr-icb" onClick={() => set({ icon: ic })}>{ic === 'none' ? 'None' : ICONS[ic]}</button>)}</div></div>
            <div className="fr-field"><span>Size</span><div className="fr-szrow" role="radiogroup" aria-label="Size">{([[1, 1], [2, 1], [1, 2], [2, 2]] as const).map(([w, h]) => <button key={`${w}${h}`} type="button" role="radio" aria-checked={draft.w === w && draft.h === h} className="fr-szb" onClick={() => set({ w, h })}>{w}×{h}</button>)}</div></div>
            <label className="fr-field"><span>Keyboard shortcut (optional, one key)</span><input type="text" maxLength={1} value={draft.key} onChange={(e) => set({ key: e.target.value.toLowerCase() })} />{keyWarn && <em className="fr-warn">{keyWarn}</em>}</label>
            <div className="fr-btnrow"><button type="button" className="fr-edbtn" onClick={() => onTest(draft)}>Test this button</button></div>
            <div className="fr-btnrow"><button type="button" className="fr-edbtn fr-danger" onClick={() => setConfirm('remove')}>Remove button</button><button type="button" className="fr-edbtn fr-save" onClick={save}>Save button</button></div>
            {confirm === 'remove' && <div className="fr-confirm" role="alertdialog" aria-label="Remove button"><p>Remove “{btn.label}” from this edit?</p><div className="fr-btnrow"><button type="button" className="fr-edbtn" onClick={() => setConfirm(null)}>Cancel</button><button type="button" className="fr-edbtn fr-danger" autoFocus onClick={onRemove}>Remove</button></div></div>}
            <p className="fr-note">Anything that changes data is checked on the server, not in the remote.</p>
          </>
        )}
        {err && <p className="fr-err" role="alert">{err}</p>}
      </div>
    </div>
  );
}
