// One tiny switch so any page (Live, header, player) can open the Radio dock without importing it.
export const RADIO_DOCK_EVENT = 'ajn:radio-dock';
export type RadioDockAction = 'open' | 'close' | 'toggle';

export function requestRadioDock(action: RadioDockAction = 'open'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<RadioDockAction>(RADIO_DOCK_EVENT, { detail: action }));
}

// The player deck asks for a station here; RadioDock (always mounted, owns the play callback) tunes it.
export const RADIO_TUNE_EVENT = 'ajn:radio-tune';
export type RadioTuneRequest = { slot: number } | { step: 1 | -1 };

export function requestRadioTune(request: RadioTuneRequest): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<RadioTuneRequest>(RADIO_TUNE_EVENT, { detail: request }));
}
