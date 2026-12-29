// Browser half of the Agent Workbench. `src/core.js` is concatenated above this
// file by scripts/build.mjs, so every helper below is in scope.

const h = React.createElement
const useState = React.useState
const useEffect = React.useEffect
const useRef = React.useRef
const useMemo = React.useMemo
const useCallback = React.useCallback
const useSyncExternalStore = React.useSyncExternalStore

const CSS = `
.dsh-wb-root {
  container: dsh-workbench / inline-size;
  min-width: 0;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--dsw-alias-label-primary, #e8eaed);
  background:
    radial-gradient(1100px 420px at 12% -8%, rgba(88, 126, 255, .13), transparent 60%),
    radial-gradient(900px 360px at 105% 0%, rgba(48, 190, 150, .09), transparent 55%),
    var(--dsw-alias-bg-layer-1, #15171c);
  font-family: var(--dsw-font-family, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
  font-size: 13px;
  line-height: 1.5;
}
.dsh-wb-root * { box-sizing: border-box; }
.dsh-wb-title > div, .dsh-wb-dock-head-main > div { min-width: 0; }
.dsh-wb-title h1 { white-space: nowrap; }
.dsh-wb-top {
  flex: none;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07));
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #15171c) 86%, transparent);
  backdrop-filter: blur(10px);
}
.dsh-wb-title { display: flex; align-items: center; gap: 11px; min-width: 0; }
.dsh-wb-mark {
  width: 30px; height: 30px; flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 9px;
  color: #dfe7ff;
  background: linear-gradient(145deg, rgba(89,124,255,.42), rgba(64,206,166,.24));
  border: 1px solid rgba(122,150,255,.32);
  box-shadow: 0 6px 18px rgba(46,78,190,.18);
  font-size: 16px;
}
.dsh-wb-title h1 { margin: 0; font-size: 14px; line-height: 19px; font-weight: 650; letter-spacing: .2px; }
.dsh-wb-title p { margin: 1px 0 0; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 11px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 60vw; }
.dsh-wb-actions { margin-left: auto; display: flex; align-items: center; gap: 7px; flex: none; }
.dsh-wb-btn {
  appearance: none; border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.1));
  background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.045));
  color: var(--dsw-alias-label-secondary, #b8bfcc);
  border-radius: 7px; padding: 5px 9px; font: inherit; font-size: 11px; line-height: 16px;
  cursor: pointer; white-space: nowrap;
}
.dsh-wb-btn:hover { color: var(--dsw-alias-label-primary, #fff); border-color: var(--dsw-alias-border-l2, rgba(255,255,255,.18)); }
.dsh-wb-btn:disabled { opacity: .45; cursor: default; }
.dsh-wb-btn-primary { color: #eef3ff; border-color: rgba(107,138,255,.44); background: linear-gradient(180deg, rgba(83,116,255,.35), rgba(65,92,220,.28)); }
.dsh-wb-btn-danger:hover { color: #ffb7b7; border-color: rgba(236,90,90,.4); background: rgba(190,44,44,.16); }
.dsh-wb-select {
  max-width: 250px; min-width: 0; border-radius: 7px; padding: 5px 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.1));
  background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.045));
  color: var(--dsw-alias-label-secondary, #b8bfcc); font: inherit; font-size: 11px;
}
.dsh-wb-body { flex: 1; min-height: 0; display: flex; }
.dsh-wb-rail {
  width: 278px; flex: none; min-height: 0; display: flex; flex-direction: column;
  border-right: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07));
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #15171c) 74%, transparent);
}
.dsh-wb-rail-head {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 11px 13px 8px; color: var(--dsw-alias-label-tertiary, #8d95a5);
  font-size: 11px; font-weight: 600; letter-spacing: .5px; text-transform: uppercase;
}
.dsh-wb-rail-head b { color: var(--dsw-alias-label-secondary, #b8bfcc); font-weight: 600; letter-spacing: 0; text-transform: none; }
.dsh-wb-list { flex: 1; min-height: 0; overflow: auto; padding: 2px 8px 12px; }
.dsh-wb-row {
  width: 100%; display: grid; grid-template-columns: 14px minmax(0,1fr); gap: 8px;
  padding: 8px 8px; border: 1px solid transparent; border-radius: 9px; cursor: pointer;
  background: transparent; color: inherit; text-align: left; font: inherit;
}
.dsh-wb-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.05)); }
.dsh-wb-row[data-open="true"] { border-color: rgba(107,138,255,.25); background: rgba(84,116,245,.09); }
.dsh-wb-row[data-active="true"] { border-color: rgba(107,138,255,.48); background: rgba(84,116,245,.16); }
.dsh-wb-row[data-external="true"] { opacity: .62; cursor: default; }
.dsh-wb-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 5px; background: var(--dsw-alias-label-caption, #6d7482); }
.dsh-wb-dot[data-tone="ok"] { background: #43c58a; box-shadow: 0 0 0 3px rgba(67,197,138,.14); animation: dsh-wb-pulse 1.8s ease-in-out infinite; }
.dsh-wb-dot[data-tone="warn"] { background: #e2b04a; box-shadow: 0 0 0 3px rgba(226,176,74,.14); }
.dsh-wb-dot[data-tone="done"] { background: transparent; box-shadow: inset 0 0 0 2px #43c58a; }
.dsh-wb-dot[data-tone="bad"] { background: #e2645c; box-shadow: 0 0 0 3px rgba(226,100,92,.14); }
@keyframes dsh-wb-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(67,197,138,.45); } 50% { box-shadow: 0 0 0 5px rgba(67,197,138,0); } }
.dsh-wb-row-main { min-width: 0; }
.dsh-wb-row-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-wb-row-title strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; }
.dsh-wb-row-meta { margin-top: 2px; display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; min-width: 0; }
.dsh-wb-row-meta span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-wb-badge {
  flex: none; display: inline-flex; align-items: center; padding: 0 5px; border-radius: 4px;
  font-size: 9px; line-height: 15px; font-weight: 600; letter-spacing: .2px;
  color: var(--dsw-alias-label-secondary, #b8bfcc);
  background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.07);
}
.dsh-wb-badge[data-mode="continuable"] { color: #9db7ff; background: rgba(90,125,255,.13); border-color: rgba(90,125,255,.2); }
.dsh-wb-badge[data-mode="one-shot"] { color: #e4c072; background: rgba(210,160,60,.12); border-color: rgba(210,160,60,.18); }
.dsh-wb-badge[data-mode="external"] { color: #b9a2ef; background: rgba(145,105,230,.13); border-color: rgba(145,105,230,.2); }
.dsh-wb-badge[data-tone="warn"] { color: #f0c572; background: rgba(210,160,60,.14); }
.dsh-wb-badge[data-tone="bad"] { color: #ff9d96; background: rgba(210,70,60,.14); }
.dsh-wb-rail-foot {
  flex: none; padding: 8px 13px 11px; color: var(--dsw-alias-label-tertiary, #7e8796);
  font-size: 10px; line-height: 15px; border-top: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.06));
}
.dsh-wb-empty { padding: 26px 14px; text-align: center; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 12px; line-height: 19px; }
.dsh-wb-empty b { display: block; color: var(--dsw-alias-label-secondary, #b8bfcc); margin-bottom: 4px; font-size: 13px; }
.dsh-wb-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dsh-wb-tabs {
  flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 10px 0;
  overflow-x: auto; scrollbar-width: none;
}
.dsh-wb-tabs::-webkit-scrollbar { display: none; }
.dsh-wb-tab {
  flex: none; display: inline-flex; align-items: center; gap: 6px; max-width: 260px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.09));
  background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.035));
  color: var(--dsw-alias-label-tertiary, #8d95a5); border-radius: 7px;
  padding: 4px 8px; font: inherit; font-size: 11px; cursor: pointer;
}
.dsh-wb-tab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-wb-tab[data-active="true"] { color: var(--dsw-alias-label-primary, #fff); border-color: rgba(107,138,255,.42); background: rgba(84,116,245,.14); }
.dsh-wb-panes {
  grid-auto-rows: minmax(230px, 1fr);
  overflow: auto; overscroll-behavior: contain;
  flex: 1; min-height: 0; display: grid; gap: 9px; padding: 8px 10px 10px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.dsh-wb-panes[data-layout="focus"] { grid-template-columns: minmax(0, 1fr); }
.dsh-wb-panes .dsh-wb-pane[hidden], .dsh-wb-panes .dsh-wb-placeholder[hidden] { display: none; }
.dsh-wb-pane {
  container: dsh-chat / inline-size;
  min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.09));
  border-radius: 12px; background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.025));
  box-shadow: 0 14px 40px rgba(0,0,0,.10);
}
.dsh-wb-pane[data-active="true"] { border-color: rgba(107,138,255,.38); box-shadow: 0 0 0 1px rgba(107,138,255,.12), 0 16px 44px rgba(0,0,0,.14); }
.dsh-wb-pane-head {
  flex: none; display: flex; align-items: center; gap: 7px; padding: 7px 9px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07));
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, #22252c) 48%, transparent);
  cursor: default;
}
.dsh-wb-pane-index {
  flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center;
  border-radius: 5px; font-size: 10px; font-weight: 700; color: #b9c8ff; background: rgba(84,116,245,.16);
}
.dsh-wb-pane-title { min-width: 0; overflow: hidden; flex: 1; display: flex; align-items: center; gap: 6px; }
.dsh-wb-pane-title strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.dsh-wb-pane-meta { color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; white-space: nowrap; }
.dsh-wb-pane-status { margin-left: 4px; display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; white-space: nowrap; }
.dsh-wb-pane-actions { margin-left: auto; display: flex; align-items: center; gap: 2px; flex: none; }
.dsh-wb-icon-btn {
  appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-tertiary, #8d95a5);
  width: 24px; height: 24px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center;
  font: inherit; font-size: 13px; cursor: pointer;
}
.dsh-wb-icon-btn:hover { color: var(--dsw-alias-label-primary, #fff); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.07)); }
.dsh-wb-icon-btn:disabled { opacity: .35; cursor: default; }
.dsh-wb-chat { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; position: relative; }
.dsh-wb-chat > * { min-height: 0; flex: 1; }
.dsh-wb-pane-error { margin: 8px; padding: 10px; border-radius: 8px; color: #ffb3ac; background: rgba(190,44,44,.12); border: 1px solid rgba(226,100,92,.24); font-size: 11px; }
.dsh-wb-pane-loading { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 12px; gap: 8px; }
.dsh-wb-spinner { width: 13px; height: 13px; border-radius: 50%; border: 2px solid rgba(255,255,255,.18); border-top-color: rgba(160,180,255,.9); animation: dsh-wb-spin .75s linear infinite; }
@keyframes dsh-wb-spin { to { transform: rotate(360deg); } }
.dsh-wb-placeholder {
  min-height: 0; display: flex; align-items: center; justify-content: center; padding: 24px;
  border: 1px dashed var(--dsw-alias-border-subtle, rgba(255,255,255,.12)); border-radius: 12px;
  color: var(--dsw-alias-label-tertiary, #8d95a5); text-align: center; font-size: 12px; line-height: 19px;
}
.dsh-wb-placeholder b { display: block; color: var(--dsw-alias-label-secondary, #b8bfcc); font-size: 13px; margin-bottom: 3px; }

/* Compact list body of the right-sidebar tab (same-window layout). */
.dsh-wb-dock {
  box-sizing: border-box; height: 100%; min-height: 0; display: flex; flex-direction: column;
  color: var(--dsw-alias-label-primary, #e8eaed); font-size: 12px;
  font-family: var(--dsw-font-family, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
}
.dsh-wb-dock * { box-sizing: border-box; }
.dsh-wb-dock-head {
  flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 10px 10px 8px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07));
}
.dsh-wb-dock-head-main { min-width: 0; flex: 1; display: flex; align-items: center; gap: 8px; }
.dsh-wb-dock-head-main strong { display: block; font-size: 12.5px; font-weight: 650; line-height: 17px; }
.dsh-wb-dock-sub { margin-top: 1px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; line-height: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-wb-dock-head-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.dsh-wb-dock-head-actions .dsh-wb-btn { padding: 3px 7px; font-size: 10px; line-height: 14px; }
.dsh-wb-dock-list { flex: 1; min-height: 0; overflow: auto; padding: 7px 8px 12px; display: flex; flex-direction: column; gap: 6px; }
.dsh-wb-dock-row {
  display: flex; flex-direction: column; gap: 4px; padding: 7px 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.09));
  border-radius: 9px; background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.03));
}
.dsh-wb-dock-row[data-running="true"] { border-color: rgba(67,197,138,.24); }
.dsh-wb-dock-row[data-archived="true"] { opacity: .58; }
.dsh-wb-dock-row-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dsh-wb-dock-row-top strong {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12px; font-weight: 600;
}
.dsh-wb-dock-path {
  margin-left: auto; flex: none; color: var(--dsw-alias-label-tertiary, #8d95a5);
  font-size: 9.5px; line-height: 14px; max-width: 44%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-wb-dock-line {
  color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10.5px; line-height: 15px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dsh-wb-dock-line[data-empty="true"] { opacity: .55; font-style: italic; }
.dsh-wb-dock-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dsh-wb-dock-actions .dsh-wb-btn { padding: 2px 7px; font-size: 10px; line-height: 15px; border-radius: 6px; }
.dsh-wb-dock-confirm {
  display: flex; flex-direction: column; gap: 5px; padding: 6px 7px; border-radius: 7px;
  color: #f0c572; background: rgba(210,160,60,.10); border: 1px solid rgba(210,160,60,.26);
  font-size: 10.5px; line-height: 15px;
}
.dsh-wb-dock-confirm-actions { display: flex; gap: 5px; }
.dsh-wb-dock-confirm-actions .dsh-wb-btn { padding: 2px 7px; font-size: 10px; line-height: 15px; }
.dsh-wb-dock-archived-head {
  margin-top: 6px; display: flex; align-items: center; gap: 6px; padding: 2px 1px;
  color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; font-weight: 600; letter-spacing: .3px;
}
.dsh-wb-dock-empty {
  padding: 22px 12px; text-align: center; color: var(--dsw-alias-label-tertiary, #8d95a5);
  font-size: 11.5px; line-height: 18px;
}
.dsh-wb-dock-empty b { display: block; color: var(--dsw-alias-label-secondary, #b8bfcc); margin-bottom: 3px; font-size: 12.5px; }
.dsh-wb-dock-foot {
  flex: none; padding: 7px 10px 9px; border-top: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.06));
  color: var(--dsw-alias-label-tertiary, #7e8796); font-size: 9.5px; line-height: 14px;
}
.dsh-wb-dock-toast {
  flex: none; margin: 6px 8px 0; padding: 6px 8px; border-radius: 7px; font-size: 10.5px;
  color: #ffb3ac; background: rgba(190,44,44,.12); border: 1px solid rgba(226,100,92,.24);
}
.dsh-wb-archived-list { display: flex; flex-direction: column; gap: 5px; }
.dsh-wb-archived-row {
  display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 7px;
  border: 1px dashed var(--dsw-alias-border-subtle, rgba(255,255,255,.12));
  color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10.5px; line-height: 15px;
}
.dsh-wb-archived-row span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-wb-archived-row .dsh-wb-btn { margin-left: auto; flex: none; padding: 2px 7px; font-size: 10px; line-height: 15px; }

/* Degraded transcript (used only when the native conversation factory is absent or throws). */
.dsh-wb-fallback { min-height: 0; display: flex; flex-direction: column; }
.dsh-wb-scroll { flex: 1; min-height: 0; overflow: auto; padding: 12px 12px 4px; }
.dsh-wb-msg { margin: 0 0 10px; border-radius: 10px; padding: 8px 10px; font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
.dsh-wb-msg[data-kind="user"] { background: rgba(84,116,245,.12); border: 1px solid rgba(84,116,245,.18); }
.dsh-wb-msg[data-kind="assistant"] { background: var(--dsw-alias-bg-layer-3, rgba(255,255,255,.04)); border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07)); }
.dsh-wb-msg[data-kind="live"] { background: rgba(67,197,138,.07); border: 1px solid rgba(67,197,138,.16); }
.dsh-wb-msg[data-kind="tool"] { background: rgba(255,255,255,.025); border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07)); font-family: var(--dsw-font-mono, ui-monospace, Consolas, monospace); font-size: 11px; }
.dsh-wb-msg[data-kind="approval"] { background: rgba(226,176,74,.09); border: 1px solid rgba(226,176,74,.22); }
.dsh-wb-msg[data-kind="turn"] { padding: 2px 0; margin: 4px 0 10px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; text-align: center; background: transparent; border: 0; }
.dsh-wb-msg-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 10px; }
.dsh-wb-msg-head b { color: var(--dsw-alias-label-secondary, #b8bfcc); font-size: 10px; }
.dsh-wb-tool-status { margin-left: auto; color: var(--dsw-alias-label-tertiary, #8d95a5); }
.dsh-wb-tool-status[data-status="error"] { color: #ff9d96; }
.dsh-wb-tool-status[data-status="done"] { color: #6cd8a2; }
.dsh-wb-tool-result { margin-top: 5px; max-height: 160px; overflow: auto; opacity: .76; white-space: pre-wrap; }
.dsh-wb-fallback-composer { flex: none; border-top: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07)); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.dsh-wb-fallback-row { display: flex; gap: 6px; align-items: flex-end; }
.dsh-wb-fallback textarea {
  min-width: 0; flex: 1; min-height: 36px; max-height: 120px; resize: vertical; border-radius: 8px; padding: 7px 9px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.12));
  background: var(--dsw-alias-bg-layer-1, #15171c); color: inherit; font: inherit; font-size: 12px;
}
.dsh-wb-fallback select { border-radius: 7px; padding: 6px; border: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.12)); background: var(--dsw-alias-bg-layer-1, #15171c); color: inherit; font: inherit; font-size: 11px; }
.dsh-wb-fallback-error { color: #ff9d96; font-size: 11px; }
.dsh-wb-readonly { padding: 8px 10px; color: var(--dsw-alias-label-tertiary, #8d95a5); font-size: 11px; border-top: 1px solid var(--dsw-alias-border-subtle, rgba(255,255,255,.07)); }
.dsh-wb-header-btn {
  display: inline-flex; align-items: center; gap: 5px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--dsw-alias-label-secondary, #b8bfcc); padding: 4px 7px;
  font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;
}
.dsh-wb-header-btn:hover { color: var(--dsw-alias-label-primary, #fff); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.06)); }
.dsh-wb-header-glyph { font-size: 13px; opacity: .9; }
.dsh-wb-toast { flex: none; margin: 5px 10px; max-height: 4.5em; overflow: auto; overflow-wrap: anywhere; padding: 7px 10px; border-radius: 8px; font-size: 11px; color: #ffb3ac; background: rgba(60,20,20,.92); border: 1px solid rgba(226,100,92,.35); box-shadow: 0 8px 24px rgba(0,0,0,.3); }
.dsh-wb-pane-approval { flex: none; margin: 6px 8px 0; padding: 7px 9px; border-radius: 8px; display: flex; align-items: center; gap: 8px; font-size: 11px; color: #f0c572; background: rgba(210,160,60,.11); border: 1px solid rgba(210,160,60,.24); }
.dsh-wb-pane-approval button { margin-left: auto; }
/* The host can open a second sidebar without resizing the browser. Size
   the grid against the space actually allocated to the workbench. */
@container dsh-workbench (max-width: 1120px) {
  .dsh-wb-rail { width: clamp(186px, 23cqi, 228px); }
  .dsh-wb-panes { grid-template-columns: minmax(0,1fr); }
  .dsh-wb-select { max-width: 24cqi; }
}
@container dsh-workbench (max-width: 760px) {
  .dsh-wb-top { align-items: stretch; flex-direction: column; gap: 6px; padding: 7px 10px; }
  .dsh-wb-title p { max-width: none; }
  .dsh-wb-actions { width: 100%; min-width: 0; gap: 5px; flex-wrap: wrap; }
  .dsh-wb-select { flex: 1 1 95px; max-width: none; }
  .dsh-wb-actions .dsh-wb-btn { padding-inline: 7px; }
  .dsh-wb-body { flex-direction: column; }
  .dsh-wb-rail { width: 100%; border: 0; }
  .dsh-wb-rail-head, .dsh-wb-rail-foot { display: none; }
  .dsh-wb-list { flex: none; display: flex; align-items: center; gap: 5px; padding: 5px 8px; }
  .dsh-wb-row, .dsh-wb-archived-row { flex: 0 0 184px; min-width: 0; padding: 6px; }
  .dsh-wb-archived-list { display: contents; }
  .dsh-wb-list > .dsh-wb-archived-head { flex: none; margin: 0; }
  .dsh-wb-list > .dsh-wb-empty { padding: 5px; }
  .dsh-wb-tabs { padding-top: 4px; }
}
@container dsh-workbench (max-width: 465px) {
  .dsh-wb-actions .dsh-wb-select { flex-basis: 100%; }
  .dsh-wb-actions .dsh-wb-btn { flex: auto; padding-inline: 4px; }
  .dsh-wb-panes { padding: 6px; gap: 7px; }
}
@container dsh-chat (max-width: 510px) {
  .dsh-wb-pane-title .dsh-wb-pane-meta { display: none; }
  .dsh-wb-pane-head { padding: 6px; gap: 4px; }
  .dsh-wb-pane-status { max-width: 35cqi; overflow: hidden; }
}
@container dsh-chat (max-width: 405px) {
  .dsh-wb-pane-title .dsh-wb-badge { display: none; }
  .dsh-wb-pane-index { display: none; }
  .dsh-wb-pane-head .dsh-wb-badge[data-tone="warn"] { display: none; }
  .dsh-wb-pane-status { max-width: 26cqi; text-overflow: ellipsis; }
  .dsh-wb-pane-approval { margin: 3px 6px; padding: 4px 6px; }
  .dsh-wb-fallback-composer { padding: 6px; }
  .dsh-wb-scroll { padding: 7px 7px 0; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-wb-dot[data-tone="ok"], .dsh-wb-spinner { animation: none; }
}
`

function installStyle() {
  if (typeof document === 'undefined') return
  if (document.getElementById('dsh-agent-workbench-style') !== null) return
  const style = document.createElement('style')
  style.id = 'dsh-agent-workbench-style'
  style.textContent = CSS
  document.head.appendChild(style)
}

function storageOrNull() {
  try {
    if (typeof window === 'undefined' || window.localStorage === undefined) return null
    return window.localStorage
  } catch (_error) {
    return null
  }
}

// ---- current conversation store -------------------------------------------------

let currentSessionId = ''
const currentListeners = new Set()

function setCurrentSession(sessionId) {
  const next = textOf(sessionId)
  if (next === currentSessionId) return
  currentSessionId = next
  for (const listener of [...currentListeners]) {
    try { listener() } catch (_error) { /* presentation listeners never break the probe */ }
  }
}

function subscribeCurrent(listener) {
  currentListeners.add(listener)
  return () => { currentListeners.delete(listener) }
}

function getCurrentSession() {
  return currentSessionId
}

function useCurrentSession() {
  return useSyncExternalStore(subscribeCurrent, getCurrentSession, getCurrentSession)
}

function useSessionList(face) {
  const subscribe = useCallback(listener => face.subscribeList(listener), [face])
  const snapshot = useCallback(() => face.listSnapshot(), [face])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

function useSessionSnapshot(session) {
  const subscribe = useMemo(() => {
    if (session === null || typeof session.subscribe !== 'function') return () => {}
    return listener => session.subscribe(listener)
  }, [session])
  const snapshot = useCallback(() => {
    if (session === null || typeof session.getSnapshot !== 'function') return null
    return session.getSnapshot()
  }, [session])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

const EMPTY_WINDOW = Object.freeze({ entries: Object.freeze([]) })

function useEventWindow(eventSource) {
  const subscribe = useMemo(() => {
    if (typeof eventSource?.subscribe !== 'function') return () => {}
    return listener => eventSource.subscribe(listener)
  }, [eventSource])
  const snapshot = useCallback(() => {
    if (typeof eventSource?.getSnapshot !== 'function') return EMPTY_WINDOW
    return eventSource.getSnapshot() ?? EMPTY_WINDOW
  }, [eventSource])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

// ---- archived-session view store ------------------------------------------------

/** The projection block one session row carries, whichever list generation published it. */
function projectionValuesOf(state, id) {
  return state?.projectionsBySession?.[id]?.values
    || state?.byId?.[id]?.projectionValues
    || undefined
}

/**
 * One store per plugin instance, shared by the dock and the full page. Some
 * hosts publish a list but lack archive actions. Merge their read-only ids
 * with locally hidden children without claiming a local hide stopped a task.
 */
class ArchiveStore {
  constructor(face) {
    this.face = face
    this.listeners = new Set()
    this.local = readArchivedIds(storageOrNull())
    this.acknowledged = new Set()
    this.cache = null
    this.unbindWorkspaces = null
  }

  subscribe = listener => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.bindWorkspaces()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.unbind()
    }
  }

  getSnapshot = () => {
    if (this.cache === null) this.cache = this.compute()
    return this.cache
  }

  compute() {
    let hostIds = [...this.acknowledged]
    let source = 'local'
    try {
      const snapshot = this.face.workspaceSnapshot()
      if (snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.archivedSessionIds)
        && (snapshot.phase === 'ready' || snapshot.phase === undefined || snapshot.archivedSessionIds.length > 0)) {
        hostIds = normalizeArchivedIds(snapshot.archivedSessionIds)
        source = 'workspaces'
      }
    } catch (_error) {
      // A missing Workspace service only drops back to the local fallback.
    }
    const normalized = normalizeArchivedIds([...hostIds, ...this.local])
    return { source, ids: normalized, set: new Set(normalized), host: new Set(hostIds) }
  }

  invalidate() {
    this.cache = null
    for (const listener of [...this.listeners]) {
      try { listener() } catch (_error) { /* presentation listeners never break the list */ }
    }
  }

  bindWorkspaces() {
    // The host may have published a new snapshot while neither view was open.
    this.cache = null
    try {
      this.unbindWorkspaces = this.face.subscribeWorkspaces(() => { this.invalidate() })
    } catch (_error) {
      this.unbindWorkspaces = null
    }
  }

  unbind() {
    if (typeof this.unbindWorkspaces === 'function') {
      try { this.unbindWorkspaces() } catch (_error) { /* noop */ }
    }
    this.unbindWorkspaces = null
  }

  rememberLocal(id) {
    const next = normalizeArchivedIds([...this.local, id])
    if (next.length === this.local.length) return true
    this.local = next
    return writeArchivedIds(storageOrNull(), next)
  }

  forgetLocal(id) {
    const next = this.local.filter(candidate => candidate !== id)
    if (next.length === this.local.length) return true
    this.local = next
    return writeArchivedIds(storageOrNull(), next)
  }

  async archive(id, running) {
    try {
      const result = await this.face.archiveSession(id, { stopActivity: running === true })
      if (result.ok) {
        this.acknowledged.add(id)
        this.forgetLocal(id)
        this.invalidate()
        return result
      }
      if (result.missing === true) {
        const persisted = this.rememberLocal(id)
        this.invalidate()
        return { ok: true, localOnly: true, persisted }
      }
      return result
    } catch (error) {
      return { ok: false, error: normalizeError(error) }
    }
  }

  async unarchive(id) {
    try {
      if (this.local.includes(id) && !this.getSnapshot().host.has(id)) {
        const persisted = this.forgetLocal(id)
        this.invalidate()
        return { ok: true, localOnly: true, persisted }
      }
      const result = await this.face.unarchiveSession(id)
      if (result.ok) {
        this.acknowledged.delete(id)
        this.forgetLocal(id)
        this.invalidate()
      }
      return result
    } catch (error) {
      return { ok: false, error: normalizeError(error) }
    }
  }
}

// ---- retention pool -------------------------------------------------------------

class RetentionPool {
  constructor(face) {
    this.face = face
    this.entries = new Map()
    this.listeners = new Set()
    this.version = 0
    this.parentId = ''
  }

  subscribe(listener) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion() {
    return this.version
  }

  emit() {
    this.version += 1
    for (const listener of [...this.listeners]) {
      try { listener() } catch (_error) { /* noop */ }
    }
  }

  get(childId) {
    return this.entries.get(childId)
  }

  releaseAll() {
    for (const entry of this.entries.values()) {
      try { entry.reference?.release?.() } catch (_error) { /* best effort */ }
    }
    this.entries.clear()
    this.parentId = ''
    this.emit()
  }

  retry(parentId, wanted, addressOf, target) {
    if (this.parentId !== parentId) return
    for (const id of wanted) {
      if (target !== undefined && id !== target) continue
      const entry = this.entries.get(id)
      if (!entry?.error) continue
      try { entry.reference?.release?.() } catch (_error) { /* best effort */ }
      this.entries.delete(id)
    }
    this.sync(parentId, wanted, addressOf)
  }

  sync(parentId, wanted, addressOf) {
    const nextParent = textOf(parentId)
    if (this.parentId !== nextParent) {
      for (const entry of this.entries.values()) {
        try { entry.reference?.release?.() } catch (_error) { /* best effort */ }
      }
      this.entries.clear()
      this.parentId = nextParent
      this.emit()
    }
    const keep = new Set(wanted)
    for (const [id, entry] of [...this.entries]) {
      if (keep.has(id)) continue
      try { entry.reference?.release?.() } catch (_error) { /* best effort */ }
      this.entries.delete(id)
      this.emit()
    }
    for (const id of wanted) {
      if (this.entries.has(id)) continue
      const address = addressOf(id)
      if (address === undefined || address === null) {
        this.entries.set(id, { id, address: null, reference: null, session: null, eventSource: null, ready: false, error: '宿主没有发布这个子会话的可寻址地址' })
        this.emit()
        continue
      }
      let reference
      try {
        reference = this.face.retain(address)
        if (!reference?.binding?.session) throw new Error('宿主没有返回可用的子会话')
        const entry = {
          id, address, reference,
          session: reference.binding.session,
          eventSource: reference.binding.eventSource,
          ready: false,
          error: null,
        }
        this.entries.set(id, entry)
        this.emit()
        Promise.resolve(reference.ready).then(() => {
          if (this.entries.get(id) !== entry) return
          entry.ready = true
          this.emit()
        }, error => {
          if (this.entries.get(id) !== entry) return
          entry.error = normalizeError(error)
          try { reference.release?.() } catch (_error) { /* best effort */ }
          entry.reference = null
          entry.session = null
          entry.eventSource = null
          this.emit()
        })
      } catch (error) {
        try { reference?.release?.() } catch (_error) { /* best effort */ }
        this.entries.set(id, { id, address, reference: null, session: null, eventSource: null, ready: false, error: normalizeError(error) })
        this.emit()
      }
    }
  }
}

// ---- small presentational helpers ----------------------------------------------

function Dot({ tone }) {
  return h('span', { className: 'dsh-wb-dot', 'data-tone': tone || 'muted', 'aria-hidden': 'true' })
}

function StatusText({ status }) {
  return h('span', { className: 'dsh-wb-pane-status', title: status.detail || '' },
    h(Dot, { tone: status.tone }),
    h('span', null, status.label))
}

function childTiming(face, state, id) {
  return state.projectionsBySession?.[id]?.values?.subagentTiming
    || state.byId?.[id]?.projectionValues?.subagentTiming
    || undefined
}

function childTone(entry, timing, status) {
  if (entry.activity === 'running') return 'ok'
  if (timing && timing.lastTurnCompleted === false) return 'bad'
  if (timing && timing.lastTurnCompleted === true) return 'done'
  if (status && status.pendingInteraction) return 'warn'
  return 'muted'
}

function FixedChatView(props) {
  return props.renderSlot('conversation.session', { view: 'chat' })
}

class PaneBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.warn('[agent-workbench] native conversation failed; using degraded pane', error)
  }

  render() {
    if (this.state.error !== null) return this.props.fallback
    return this.props.children
  }
}

// ---- fallback conversation ------------------------------------------------------

function FallbackMessage({ node }) {
  if (node.kind === 'turn') {
    return h('div', { className: 'dsh-wb-msg', 'data-kind': 'turn' }, node.text)
  }
  if (node.kind === 'approval') {
    return h('div', { className: 'dsh-wb-msg', 'data-kind': 'approval' },
      h('div', { className: 'dsh-wb-msg-head' }, h('b', null, '审批'), h('span', null, node.status === 'asked' ? '等待决定' : '已决定')),
      h('div', null, node.text),
      node.reason ? h('div', { className: 'dsh-wb-tool-result' }, node.reason) : null)
  }
  if (node.kind === 'tool') {
    return h('div', { className: 'dsh-wb-msg', 'data-kind': 'tool' },
      h('div', { className: 'dsh-wb-msg-head' },
        h('b', null, node.name || 'tool'),
        h('span', { className: 'dsh-wb-tool-status', 'data-status': node.status }, node.status === 'running' ? '运行中…' : node.status === 'error' ? '失败' : '完成')),
      h('div', null, node.summary || node.name || 'tool'),
      node.result ? h('div', { className: 'dsh-wb-tool-result' }, node.result) : null)
  }
  return h('div', { className: 'dsh-wb-msg', 'data-kind': node.kind },
    h('div', { className: 'dsh-wb-msg-head' },
      h('b', null, node.kind === 'user' ? (node.source === 'subagent-settled' ? '子代理回报' : '用户') : node.kind === 'assistant' ? '助手' : '实时'),
      node.interrupted ? h('span', null, '已中断') : null),
    node.reasoning ? h('details', null, h('summary', null, '推理'), h('div', { className: 'dsh-wb-tool-result' }, node.reasoning)) : null,
    node.text ? h('div', null, node.text) : null,
    node.images ? h('div', { className: 'dsh-wb-tool-result' }, `[${node.images} 张图片]`) : null,
    node.files ? h('div', { className: 'dsh-wb-tool-result' }, `[${node.files} 个文件]`) : null)
}

function ApprovalInline({ pending, onAnswer }) {
  if (pending === undefined || pending === null || pending.kind !== 'approval') return null
  if (typeof pending.answer !== 'function') return null
  return h('div', { className: 'dsh-wb-msg', 'data-kind': 'approval' },
    h('div', { className: 'dsh-wb-msg-head' }, h('b', null, '待审批'), h('span', null, pending.toolName || 'tool')),
    pending.reason ? h('div', { className: 'dsh-wb-tool-result' }, pending.reason) : null,
    h('div', { className: 'dsh-wb-fallback-row', style: { marginTop: '7px' } },
      h('button', {
        type: 'button', className: 'dsh-wb-btn', disabled: pending.answerable === false,
        onClick: () => { void onAnswer('rejected') },
      }, '拒绝'),
      h('button', {
        type: 'button', className: 'dsh-wb-btn dsh-wb-btn-primary', disabled: pending.answerable === false,
        onClick: () => { void onAnswer('allowed-once') },
      }, '允许一次')))
}

function FallbackConversation({ entry, session, eventSource, pending, onStop, stopStatus }) {
  const window = useEventWindow(eventSource)
  const folded = useMemo(() => foldTranscript(window.entries, { limit: 250 }), [window])
  const scrollRef = useRef(null)
  const stickRef = useRef(true)
  const [text, setText] = useState('')
  const [delivery, setDelivery] = useState('queue')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const follow = () => {
      if (box.clientHeight && stickRef.current) box.scrollTop = box.scrollHeight
    }
    follow()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(follow)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const box = scrollRef.current
    if (box?.clientHeight && stickRef.current) box.scrollTop = box.scrollHeight
  }, [folded, pending])

  const onScroll = () => {
    const box = scrollRef.current
    if (!box?.clientHeight) return
    stickRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48
  }

  const send = async event => {
    event.preventDefault()
    const value = text.trim()
    if (value === '' || sending) return
    setSending(true)
    setError('')
    try {
      const mode = delivery === 'steer' ? 'steer' : 'queue'
      const result = await session.prompt([{ type: 'text', text: value }], mode)
      if (result?.ok === false) {
        setError(normalizeError(result.error))
      } else if (result?.value?.accepted === false || result?.accepted === false) {
        setError('宿主未接收消息，草稿已保留。')
      } else {
        setText('')
      }
    } catch (caught) {
      setError(normalizeError(caught))
    } finally {
      setSending(false)
    }
  }

  const readOnly = entry.mode === 'one-shot' || entry.mode === 'unknown'
  return h('div', { className: 'dsh-wb-fallback' },
    h('div', { className: 'dsh-wb-scroll', ref: scrollRef, onScroll },
      folded.nodes.length === 0
        ? h('div', { className: 'dsh-wb-empty' }, h('b', null, '尚无消息'), '这个子会话的历史尚未进入当前窗口。')
        : folded.nodes.map(node => h(FallbackMessage, { key: node.key, node })),
      h(ApprovalInline, {
        pending,
        onAnswer: async outcome => {
          try { await pending.answer(outcome) } catch (caught) { setError(normalizeError(caught)) }
        },
      })),
    readOnly
      ? h('div', { className: 'dsh-wb-readonly' }, `${modeLabel(entry.mode)}子会话为只读记录；仍可查看实时状态。`)
      : h('form', { className: 'dsh-wb-fallback-composer', onSubmit: send },
        h('div', { className: 'dsh-wb-fallback-row' },
          h('textarea', {
            value: text, placeholder: '直接给这个子会话发消息…', disabled: sending,
            onChange: event => setText(event.target.value),
            onKeyDown: event => {
              if (!event.nativeEvent.isComposing && !event.repeat && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send(event)
            },
          }),
          h('select', { value: delivery, onChange: event => setDelivery(event.target.value), disabled: sending, title: '发送方式' },
            h('option', { value: 'queue' }, '排队'),
            h('option', { value: 'steer' }, '插入')),
          h('button', { type: 'submit', className: 'dsh-wb-btn dsh-wb-btn-primary', disabled: sending || text.trim() === '' }, sending ? '发送中…' : '发送')),
        stopStatus.key === 'running' || stopStatus.key === 'stopping' || stopStatus.key === 'stop-requesting'
          ? h('div', { className: 'dsh-wb-fallback-row' },
            h('button', { type: 'button', className: 'dsh-wb-btn dsh-wb-btn-danger', onClick: onStop, disabled: stopStatus.key === 'stop-requesting' || stopStatus.key === 'stopping' }, '停止'),
            h('span', { className: 'dsh-wb-pane-meta' }, stopStatus.label))
          : null,
        error ? h('div', { className: 'dsh-wb-fallback-error', role: 'alert' }, error) : null))
}

// ---- native pane ----------------------------------------------------------------

// Invoke the host factory *inside* the boundary: it can throw before returning
// a React element, not only while rendering that element.
function EmbeddedConversation({ renderFactorySlot, fallback }) {
  return renderFactorySlot(
    'conversation.content',
    { variant: 'embedded', phase: 'active', hero: false },
    { slots: { views: FixedChatView }, fallback },
  ) ?? fallback
}

function NativePane({ entry, renderFactorySlot, pending, onStop, stopStatus }) {
  const fallback = h(FallbackConversation, {
    entry, session: entry.session, eventSource: entry.eventSource, pending, onStop, stopStatus,
  })
  if (typeof renderFactorySlot !== 'function') return fallback
  return h(PaneBoundary, { fallback }, h(EmbeddedConversation, { renderFactorySlot, fallback }))
}

// ---- pane -----------------------------------------------------------------------

// A delayed cancellation belongs to the turn which issued it. Comparing
// request objects (not timestamps) also handles two turns in one millisecond.
function useTurnStop(running, cancel, refresh) {
  const [request, setRequest] = useState(null)
  const pending = useRef(null)
  useEffect(() => {
    if (running) {
      pending.current = null
      setRequest(null)
    }
  }, [running])
  useEffect(() => () => { pending.current = null }, [])

  const stop = async () => {
    if (!running || pending.current !== null) return
    const token = { phase: 'requesting', at: Date.now() }
    pending.current = token
    setRequest(token)
    try {
      const result = await cancel()
      if (pending.current !== token) return
      if (result?.ok === false) throw new Error(normalizeError(result.error))
      if (result?.value?.accepted === false || result?.accepted === false) {
        throw new Error('宿主未接受本轮停止请求')
      }
      setRequest({ phase: 'accepted', at: token.at })
      void refresh().catch(() => {})
    } catch (error) {
      if (pending.current !== token) return
      pending.current = null
      setRequest({ phase: 'error', at: token.at, message: normalizeError(error) })
    }
  }
  return [request, stop]
}

function Pane({
  entry, index, active, hidden, face, useSessionStatus, useSessions, onFocus, onClose, renderFactorySlot,
}) {
  const snapshot = useSessionSnapshot(entry.session)
  const status = useSessionStatus(state => state.get(entry.id))
  const timing = useSessions(state => {
    const projection = state.projectionsBySession?.[entry.id]
    return projection?.values?.subagentTiming || state.byId?.[entry.id]?.projectionValues?.subagentTiming
  })
  const running = snapshot !== null && snapshot !== undefined
    ? snapshot.running === true
    : status !== undefined && status !== null && status.running === true
  const [stopRequest, stop] = useTurnStop(
    running, () => entry.session.cancel(), () => face.refreshProjections(entry.id),
  )
  const [toast, setToast] = useState('')
  useEffect(() => {
    setToast('')
    face.refreshProjections(entry.id).catch(() => {})
  }, [entry.id, face])

  const stopStatus = deriveStopStatus({
    running,
    stopRequest,
    lastTurnCompleted: timing?.lastTurnCompleted,
  })

  const openMain = async () => {
    const result = await face.openSession(entry.address)
    setToast(result.ok ? '' : result.error)
  }
  const openSidebar = async () => {
    const result = await face.openSidebar(entry.address)
    setToast(result.ok ? '' : result.error)
  }

  const pending = status?.pendingInteraction
  const approval = pending !== undefined && pending !== null && pending.kind === 'approval'
  return h('section', {
    className: 'dsh-wb-pane', hidden,
    'data-active': active ? 'true' : 'false',
    'aria-label': `${entry.label} 子会话`,
    onPointerDown: onFocus,
    onFocusCapture: onFocus,
  },
  h('header', { className: 'dsh-wb-pane-head' },
    h('span', { className: 'dsh-wb-pane-index' }, index === 0 ? 'A' : 'B'),
    h('div', { className: 'dsh-wb-pane-title' },
      h(Dot, { tone: childTone(entry, timing, status) }),
      h('strong', { title: entry.label }, entry.label),
      h('span', { className: 'dsh-wb-badge', 'data-mode': entry.mode }, modeLabel(entry.mode)),
      h('span', { className: 'dsh-wb-pane-meta' }, shortId(entry.id, 10))),
    h(StatusText, { status: stopStatus }),
    approval ? h('span', { className: 'dsh-wb-badge', 'data-tone': 'warn', title: pending.reason || '' }, '待审批') : null,
    h('div', { className: 'dsh-wb-pane-actions' },
      h('button', {
        type: 'button', className: 'dsh-wb-icon-btn', title: '停止（请求宿主中断当前轮）',
        disabled: !running || stopStatus.key === 'stopping' || stopStatus.key === 'stop-requesting',
        onClick: event => { event.stopPropagation(); void stop() },
      }, '■'),
      h('button', {
        type: 'button', className: 'dsh-wb-icon-btn', title: '在主对话区打开',
        onClick: event => { event.stopPropagation(); void openMain() },
      }, '↗'),
      h('button', {
        type: 'button', className: 'dsh-wb-icon-btn', title: '在右侧栏打开',
        onClick: event => { event.stopPropagation(); void openSidebar() },
      }, '◫'),
      h('button', {
        type: 'button', className: 'dsh-wb-icon-btn', title: '从工作台移除（不删除会话）',
        onClick: event => { event.stopPropagation(); onClose() },
      }, '×'))),
  approval && h('div', { className: 'dsh-wb-pane-approval' },
    h('span', null, `审批请求 · ${pending.toolName || 'tool'}`),
    h('span', { className: 'dsh-wb-pane-meta' }, '请在会话中处理')),
  toast !== '' ? h('div', { className: 'dsh-wb-toast', role: 'alert' }, toast) : null,
  h('div', { className: 'dsh-wb-chat' },
    entry.ready
      ? h(NativePane, { entry, renderFactorySlot, pending, onStop: stop, stopStatus })
      : h('div', { className: 'dsh-wb-pane-loading' },
        h('span', { className: 'dsh-wb-spinner' }),
        h('span', null, entry.error || '正在打开子会话…'))))
}

// ---- right-sidebar dock (same-window layout) ------------------------------------

/** Status chip facts for one compact row; archived rows never look runnable. */
function dockStatus(entry, values, archived, stopRequest) {
  if (archived) return { key: 'archived', label: '已归档', detail: '已从常用列表归档，可恢复', tone: 'muted' }
  const timing = values?.subagentTiming
  return deriveStopStatus({
    running: entry.activity === 'running',
    stopRequest,
    lastTurnCompleted: timing?.lastTurnCompleted,
  })
}

function dockAddress(face, parentId, entry) {
  if (entry === undefined || entry === null) return undefined
  try {
    const known = face.subagentAddress(entry.id)
    if (known !== undefined && known !== null) return known
  } catch (_error) { /* fall through to the catalog-derived address */ }
  return addressOf(parentId, entry.id, entry.mode)
}

function DockRow({
  entry, parentId, face, archived, values, confirming, busy, onOpen, onRefresh,
  onArchive, onUnarchive, onAskArchive, onCancelArchive,
}) {
  const running = entry.activity === 'running'
  const [stopRequest, onStop] = useTurnStop(running, () => {
    const address = dockAddress(face, parentId, entry)
    if (address === undefined) throw new Error('宿主没有发布这个子会话的可寻址地址')
    return face.cancelChild(address)
  }, () => face.refreshProjections(entry.id))
  const status = dockStatus(entry, values, archived, stopRequest)
  const backend = backendLabel(providerOf(values))
  const summary = latestOutputLine(values)
  const canOpen = entry.local && dockAddress(face, parentId, entry) !== undefined
  const pending = busy === true
  return h('div', {
    className: 'dsh-wb-dock-row',
    'data-session-id': entry.id,
    'data-running': running && !archived ? 'true' : 'false',
    'data-archived': archived ? 'true' : 'false',
  },
  h('div', { className: 'dsh-wb-dock-row-top' },
    h(Dot, { tone: archived ? 'muted' : status.tone }),
    h('strong', { title: entry.label }, roleLabel(entry)),
    h('span', { className: 'dsh-wb-badge', title: '会话模式', 'data-mode': entry.mode }, modeLabel(entry.mode)),
    backend !== ''
      ? h('span', { className: 'dsh-wb-badge', title: `后端 · ${backend}`, 'data-tone': 'backend' }, backend)
      : h('span', { className: 'dsh-wb-badge', title: '宿主尚未发布 provider 投影' }, '后端未知'),
    h('span', { className: 'dsh-wb-dock-path', title: entry.label }, shortId(entry.id, 10))),
  h('div', { className: 'dsh-wb-dock-line', 'data-empty': summary === '' ? 'true' : 'false', title: summary },
    summary !== '' ? summary : (archived ? '已归档，恢复后可继续' : running ? '运行中，等待输出…' : '尚无已载入的输出')),
  h('div', { className: 'dsh-wb-dock-line', title: entry.label },
    `${status.label}${status.detail ? ` · ${status.detail}` : ''}`),
  confirming
    ? h('div', { className: 'dsh-wb-dock-confirm', role: 'alert' },
      h('span', null, archiveConfirmText(entry.label, running)),
      h('div', { className: 'dsh-wb-dock-confirm-actions' },
        h('button', {
          type: 'button', className: 'dsh-wb-btn dsh-wb-btn-danger', disabled: pending,
          onClick: () => { void onArchive() },
        }, pending ? '归档中…' : '确认归档'),
        h('button', { type: 'button', className: 'dsh-wb-btn', disabled: pending, onClick: onCancelArchive }, '取消')))
    : h('div', { className: 'dsh-wb-dock-actions' },
      archived
        ? h('button', {
          type: 'button', className: 'dsh-wb-btn dsh-wb-btn-primary', disabled: pending,
          title: '恢复这个子会话（归档可逆）', onClick: () => { void onUnarchive() },
        }, pending ? '恢复中…' : '恢复')
        : h('button', {
          type: 'button', className: 'dsh-wb-btn dsh-wb-btn-primary', disabled: !canOpen,
          title: entry.local ? '在右侧栏打开这个子会话' : '这个外部任务没有可打开的子会话',
          onClick: () => { void onOpen() },
        }, '打开'),
      archived ? null : h('button', {
        type: 'button', className: 'dsh-wb-btn', disabled: !running || status.key === 'stopping' || status.key === 'stop-requesting',
        title: '停止（请求宿主中断当前轮）', onClick: () => { void onStop() },
      }, status.key === 'stop-requesting' ? '停止中…' : '停止'),
      archived ? null : h('button', {
        type: 'button', className: 'dsh-wb-btn', title: '刷新这个子会话的投影', onClick: () => { void onRefresh() },
      }, '刷新'),
      archived ? null : h('button', {
        type: 'button', className: 'dsh-wb-btn dsh-wb-btn-danger', disabled: pending,
        title: '归档这个子会话（可恢复）', onClick: onAskArchive,
      }, '归档')))
}

/**
 * Compact body of the `agent-workbench` right-sidebar page tab. It lists the
 * children of the session the tab lives in and drives the same face methods
 * the full-page Workbench uses; it never retains conversations just to list.
 */
function DockBody(props) {
  installStyle()
  const face = props.face
  const state = useSessionList(face)
  const current = useCurrentSession()
  const anchor = textOf(props.sessionId) || current
  const parentId = useMemo(
    () => (anchor === '' ? '' : (face.rootOf(anchor) || anchor)),
    [anchor, face, state.byId],
  )
  const catalog = useMemo(() => {
    const projected = state.projectionsBySession?.[parentId]?.values?.subagentCatalog
    const legacy = state.subagentsByParent?.[parentId]?.entries
    return normalizeCatalog(projected ?? legacy, id => state.byId?.[id]?.running === true)
  }, [state.projectionsBySession, state.subagentsByParent, state.byId, parentId])

  const archive = face.archive
  const archived = useSyncExternalStore(archive.subscribe, archive.getSnapshot, archive.getSnapshot)

  const [confirming, setConfirming] = useState('')
  const [busyId, setBusyId] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState('')

  const activeRows = useMemo(() => partitionCatalog(catalog, archived.set).active, [catalog, archived])
  const archivedRows = useMemo(() => partitionCatalog(catalog, archived.set).archived, [catalog, archived])
  const runningCount = activeRows.filter(entry => entry.activity === 'running').length
  const parentSummary = parentId === '' ? undefined : state.byId?.[parentId]
  const parentTitle = parentSummary?.displayTitle || parentSummary?.title
    || (parentId === '' ? '未选择主会话' : shortId(parentId, 12))

  // A refresh can itself publish new list objects. Only a change in the
  // requested ids (not new object identities) should start another request.
  const refreshIds = JSON.stringify(activeRows.filter(row => row.local).map(row => row.id).sort())
  const refresh = useCallback(async () => {
    if (parentId === '') return
    setRefreshing(true)
    try {
      const tasks = [face.refreshProjections(parentId)]
      for (const id of JSON.parse(refreshIds)) tasks.push(face.refreshProjections(id))
      const results = await Promise.allSettled(tasks)
      const failure = results.find(result => result.status === 'rejected')
      if (failure) setToast(normalizeError(failure.reason))
    } catch (error) {
      setToast(normalizeError(error))
    } finally {
      setRefreshing(false)
    }
  }, [face, parentId, refreshIds])

  useEffect(() => {
    if (parentId === '') return
    void refresh()
    const onChange = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onChange)
    return () => { document.removeEventListener('visibilitychange', onChange) }
  }, [refresh, parentId])

  useEffect(() => {
    // A row that leaves the catalog or gets archived cannot keep a stale confirmation.
    if (confirming === '') return
    if (!activeRows.some(entry => entry.id === confirming)) setConfirming('')
  }, [confirming, activeRows])

  const openChild = async entry => {
    if (!entry.local) return
    const address = dockAddress(face, parentId, entry)
    if (address === undefined) { setToast('宿主没有发布这个子会话的可寻址地址'); return }
    const result = await face.openSidebar(address)
    if (!result.ok) setToast(result.error)
  }

  const refreshChild = async entry => {
    setBusyId(entry.id)
    try { await face.refreshProjections(entry.id) } catch (error) { setToast(normalizeError(error)) } finally { setBusyId('') }
  }

  const archiveChild = async entry => {
    setBusyId(entry.id)
    try {
      const result = await archive.archive(entry.id, entry.activity === 'running')
      if (!result.ok) { setToast(result.error); return }
      setConfirming('')
      if (result.localOnly) {
        const where = result.persisted ? '仅在本机工作台隐藏' : '暂时隐藏，刷新后会重新显示'
        setToast(`宿主没有会话归档接口；${where}。${entry.activity === 'running' ? '任务仍在运行。' : ''}`)
      } else setToast('')
    } finally {
      setBusyId('')
    }
  }

  const unarchiveChild = async entry => {
    setBusyId(entry.id)
    try {
      const result = await archive.unarchive(entry.id)
      if (!result.ok) setToast(result.error)
      else if (result.localOnly) setToast(result.persisted ? '已清理本机隐藏记录。' : '本次已恢复，本机隐藏记录未能写入。')
    } finally {
      setBusyId('')
    }
  }

  return h('div', { className: 'dsh-wb-dock', 'data-dsh-workbench-dock': '' },
    h('div', { className: 'dsh-wb-dock-head' },
      h('div', { className: 'dsh-wb-dock-head-main' },
        h('span', { className: 'dsh-wb-mark', 'aria-hidden': 'true' }, '◇'),
        h('div', { style: { minWidth: 0 } },
          h('strong', null, '代理工作台'),
          h('div', { className: 'dsh-wb-dock-sub', title: parentTitle },
            `${parentTitle} · ${activeRows.length} 个子会话 · ${runningCount} 运行中${archivedRows.length > 0 ? ` · ${archivedRows.length} 已归档` : ''}`))),
      h('div', { className: 'dsh-wb-dock-head-actions' },
        h('button', {
          type: 'button', className: 'dsh-wb-btn', disabled: refreshing || parentId === '',
          title: '刷新父会话目录与子会话投影', onClick: () => { void refresh() },
        }, refreshing ? '刷新中…' : '刷新'),
        h('button', {
          type: 'button', className: 'dsh-wb-btn', title: '打开完整工作台（会盖住主对话）',
          onClick: () => { if (!face.selectPanel(WORKBENCH_ID)) setToast('当前宿主没有可用的主面板导航'); },
        }, '整页'))),
    toast !== '' ? h('div', { className: 'dsh-wb-dock-toast', role: 'alert' }, toast) : null,
    h('div', { className: 'dsh-wb-dock-list' },
      activeRows.length === 0 && archivedRows.length === 0
        ? h('div', { className: 'dsh-wb-dock-empty' },
          h('b', null, parentId === '' ? '先打开一个对话' : '这个主会话还没有子会话'),
          parentId === '' ? '工作台会跟随当前对话；打开一个会话后这里会实时出现它的子会话。' : '在主对话里派工后，这里会实时出现子会话。')
        : activeRows.map(entry => h(DockRow, {
          key: JSON.stringify([parentId, entry.id]),
          entry,
          parentId,
          face,
          archived: false,
          values: projectionValuesOf(state, entry.id),
          confirming: confirming === entry.id,
          busy: busyId === entry.id,
          onOpen: () => openChild(entry),
          onRefresh: () => refreshChild(entry),
          onArchive: () => archiveChild(entry),
          onUnarchive: () => unarchiveChild(entry),
          onAskArchive: () => { setToast(''); setConfirming(entry.id) },
          onCancelArchive: () => setConfirming(''),
        })),
      archivedRows.length > 0
        ? h('div', { className: 'dsh-wb-archived-head' }, `已归档 · ${archivedRows.length}`)
        : null,
      archivedRows.length > 0
        ? h('div', { className: 'dsh-wb-archived-list' },
          archivedRows.map(entry => h(DockRow, {
            key: entry.id,
            entry,
            parentId,
            face,
            archived: true,
            values: projectionValuesOf(state, entry.id),
            confirming: false,
            busy: busyId === entry.id,
            onOpen: () => openChild(entry),
            onRefresh: () => refreshChild(entry),
            onArchive: () => {},
            onUnarchive: () => unarchiveChild(entry),
            onAskArchive: () => {},
            onCancelArchive: () => {},
          })))
        : null),
    h('div', { className: 'dsh-wb-dock-foot' },
      '归档不会删除文件。宿主不支持归档时只在工作台隐藏，不会停止任务。'))
}

// ---- workbench ------------------------------------------------------------------

function Workbench({
  face, renderFactorySlot, SessionProvider, useSessionStatus, useSessions,
}) {
  installStyle()
  const state = useSessionList(face)
  const current = useCurrentSession()
  const [store, setStore] = useState(() => readWorkbenchState(storageOrNull()))
  const [manualParent, setManualParent] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState('')
  const poolRef = useRef(null)
  if (poolRef.current === null) poolRef.current = new RetentionPool(face)
  const pool = poolRef.current
  useSyncExternalStore(
    useCallback(listener => pool.subscribe(listener), [pool]),
    useCallback(() => pool.getVersion(), [pool]),
    useCallback(() => pool.getVersion(), [pool]),
  )
  useEffect(() => () => { pool.releaseAll() }, [pool])

  const archive = face.archive
  const archived = useSyncExternalStore(archive.subscribe, archive.getSnapshot, archive.getSnapshot)

  const currentRoot = useMemo(() => rootSessionId(current, id => ({
    parentId: state.byId?.[id]?.parentId,
    address: face.subagentAddress(id),
  })), [current, state.byId, face])

  const parentId = manualParent || currentRoot || store.lastParentId || ''
  const parentState = useMemo(() => stateForParent(store, parentId), [store, parentId])
  const catalogAll = useMemo(() => {
    const projected = state.projectionsBySession?.[parentId]?.values?.subagentCatalog
    const legacy = state.subagentsByParent?.[parentId]?.entries
    return normalizeCatalog(projected ?? legacy, id => state.byId?.[id]?.running === true)
  }, [state.projectionsBySession, state.subagentsByParent, state.byId, parentId])
  const catalog = useMemo(() => partitionCatalog(catalogAll, archived.set).active, [catalogAll, archived])
  const archivedRows = useMemo(() => partitionCatalog(catalogAll, archived.set).archived, [catalogAll, archived])
  const parentSummary = parentId === '' ? undefined : state.byId?.[parentId]
  const parentTitle = parentSummary?.displayTitle || parentSummary?.title || (parentId === '' ? '未选择主会话' : shortId(parentId, 12))
  const runningCount = catalog.filter(entry => entry.activity === 'running').length

  useEffect(() => {
    if (parentId === '' || store.lastParentId === parentId) return
    const next = { ...store, lastParentId: parentId }
    setStore(next)
  }, [parentId, store])
  useEffect(() => {
    const storage = storageOrNull()
    if (storage !== null) writeWorkbenchState(storage, store)
  }, [store])

  useEffect(() => {
    if (parentId === '') return
    setToast('')
    const load = () => face.refreshProjections(parentId).catch(error => setToast(normalizeError(error)))
    void load()
    const onChange = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onChange)
    return () => { document.removeEventListener('visibilitychange', onChange) }
  }, [face, parentId])

  // Seed two panes from the first real catalog once; later user closes stay closed.
  const catalogKey = catalog.map(entry => `${entry.id}:${entry.mode}:${entry.activity}`).join('|')
  useEffect(() => {
    if (parentId === '' || catalog.length === 0) return
    if (parentState.seeded) return
    const openIds = defaultOpenIds(catalog)
    const next = updateParentState(store, parentId, {
      openIds,
      focusedPane: 0,
      activeId: openIds[0] || '',
      seeded: true,
    })
    setStore(next)
  }, [catalogKey, parentId, parentState.seeded, store])

  // Drop panes whose child vanished from the catalog.
  useEffect(() => {
    if (parentId === '' || catalog.length === 0 || !parentState.seeded) return
    const valid = new Set(catalog.filter(entry => entry.local).map(entry => entry.id))
    const kept = parentState.openIds.filter(id => valid.has(id))
    if (kept.length === parentState.openIds.length) return
    setStore(updateParentState(store, parentId, {
      openIds: kept,
      activeId: kept.includes(parentState.activeId) ? parentState.activeId : (kept[0] || ''),
      focusedPane: kept.length < 2 ? 0 : parentState.focusedPane,
    }))
  }, [catalogKey, parentId, parentState.seeded, parentState.openIds, parentState.activeId, parentState.focusedPane, store])

  const catalogById = useMemo(() => new Map(catalog.map(entry => [entry.id, entry])), [catalog])
  const addressFor = useCallback(id => {
    const entry = catalogById.get(id)
    if (entry !== undefined) return addressOf(parentId, id, entry.mode)
    return face.subagentAddress(id)
  }, [catalogById, parentId, face])

  const openIds = useMemo(() => parentState.openIds.filter(id => {
    const entry = catalogById.get(id)
    return entry !== undefined && entry.local
  }), [parentState.openIds, catalogById])
  const wantedKey = openIds.join('|')
  useEffect(() => {
    if (parentId === '') { pool.releaseAll(); return }
    pool.sync(parentId, openIds, addressFor)
  }, [pool, parentId, wantedKey, addressFor, openIds])

  const refresh = useCallback(async () => {
    if (parentId === '') return
    pool.retry(parentId, openIds, addressFor)
    setRefreshing(true)
    setToast('')
    try {
      await face.refreshProjections(parentId)
      for (const id of openIds) await face.refreshProjections(id)
    } catch (error) {
      setToast(normalizeError(error))
    } finally {
      setRefreshing(false)
    }
  }, [face, parentId, openIds, pool, addressFor])

  const focusPane = index => {
    const id = openIds[index]
    if (id === undefined) return
    setToast('')
    setStore(updateParentState(store, parentId, { focusedPane: index === 1 ? 1 : 0, activeId: id }))
  }
  const selectChild = id => {
    const entry = catalogById.get(id)
    if (entry === undefined || !entry.local) {
      setToast('外部子代理没有本地会话，不能在工作台里续聊。')
      return
    }
    setToast('')
    const placed = placeInPane(openIds, id, parentState.focusedPane, MAX_PANES)
    setStore(updateParentState(store, parentId, {
      openIds: placed.openIds,
      focusedPane: placed.focusedPane,
      activeId: id,
      seeded: true,
    }))
  }
  const closeChild = id => {
    const kept = removeFromPanes(openIds, id)
    setStore(updateParentState(store, parentId, {
      openIds: kept,
      activeId: kept.includes(parentState.activeId) ? parentState.activeId : (kept[0] || ''),
      focusedPane: kept.length < 2 ? 0 : parentState.focusedPane,
      seeded: true,
    }))
  }
  const restoreChild = async entry => {
    const result = await archive.unarchive(entry.id)
    if (!result.ok) setToast(result.error)
    else if (result.localOnly) setToast(result.persisted ? '已清理本机隐藏记录。' : '本次已恢复，本机隐藏记录未能写入。')
    else setToast('')
  }
  const toggleLayout = () => {
    setStore(updateParentState(store, parentId, {
      layout: parentState.layout === 'focus' ? 'split' : 'focus',
    }))
  }
  const followCurrent = () => {
    setManualParent('')
    if (currentRoot !== '') setToast('已跟随当前对话')
    else setToast('当前没有可跟随的对话')
  }
  const pickParent = event => {
    const value = event.target.value
    if (value === '') { followCurrent(); return }
    setManualParent(value)
    setStore(updateParentState(store, value, {}))
  }
  const parentCandidates = useMemo(() => {
    const out = []
    for (const id of state.ids || []) {
      const row = state.byId?.[id]
      if (row === undefined || row.origin === 'subagent') continue
      out.push({ id, label: row.displayTitle || row.title || shortId(id, 10) })
    }
    return out
  }, [state.ids, state.byId])

  const paneEntries = openIds.map(id => ({ id, entry: catalogById.get(id), runtime: pool.get(id) }))
  // Hide rather than unmount the second view. Both references are retained
  // in focus mode, and each native composer owns its own unsent draft.
  const focused = parentState.focusedPane === 1 && paneEntries.length > 1 ? 1 : 0
  const hiddenAt = index => parentState.layout === 'focus' && index !== focused
  const renderPane = (pane, index) => {
    const runtime = pane.runtime
    if (runtime === undefined || runtime === null) {
      return h('div', { className: 'dsh-wb-placeholder', key: `pane-${index}`, hidden: hiddenAt(index) },
        h('div', null, h('b', null, '正在准备这个子会话'), '保留引用并恢复历史…'))
    }
    if (runtime.error || runtime.reference === null || runtime.session === null) {
      return h('div', { className: 'dsh-wb-placeholder', key: `pane-${index}`, hidden: hiddenAt(index) },
        h('div', { role: 'alert' }, h('b', null, '无法打开子会话'),
          h('p', null, runtime.error || '宿主没有返回可用绑定'),
          h('button', { type: 'button', className: 'dsh-wb-btn',
            onClick: () => pool.retry(parentId, openIds, addressFor, pane.id) }, '重试')))
    }
    return h(SessionProvider, { key: JSON.stringify([parentId, pane.id]), session: runtime.reference },
      h(Pane, {
        entry: { ...pane.entry, ...runtime, id: pane.id },
        index,
        active: parentState.activeId === pane.id,
        hidden: hiddenAt(index),
        face,
        useSessionStatus,
        useSessions,
        onFocus: () => focusPane(index),
        onClose: () => closeChild(pane.id),
        renderFactorySlot,
      }))
  }

  const panes = []
  for (let index = 0; index < MAX_PANES; index += 1) {
    const pane = paneEntries[index]
    panes.push(pane === undefined
      ? h('div', { className: 'dsh-wb-placeholder', key: `empty-${index}`, hidden: hiddenAt(index) },
        h('div', null, h('b', null, index === 0 ? '选择一个子会话' : '第二个位置空着'), '从左栏点击任意子会话，即可在这里打开并续聊。'))
      : renderPane(pane, index))
  }

  return h('div', { className: 'dsh-wb-root', 'data-dsh-workbench': '' },
    h('header', { className: 'dsh-wb-top' },
      h('div', { className: 'dsh-wb-title' },
        h('span', { className: 'dsh-wb-mark', 'aria-hidden': 'true' }, '◇'),
        h('div', null,
          h('h1', null, '代理工作台'),
          h('p', null, `${parentTitle} · ${catalog.length} 个子会话 · ${runningCount} 个运行中${archivedRows.length > 0 ? ` · ${archivedRows.length} 个已归档` : ''}`))),
      h('div', { className: 'dsh-wb-actions' },
        h('select', {
          className: 'dsh-wb-select', value: manualParent, onChange: pickParent,
          title: '工作台跟随的主会话',
        },
        h('option', { value: '' }, `跟随当前对话${currentRoot ? ` · ${shortId(currentRoot, 8)}` : ''}`),
        parentCandidates.map(candidate => h('option', { key: candidate.id, value: candidate.id }, candidate.label))),
        h('button', { type: 'button', className: 'dsh-wb-btn', onClick: followCurrent, title: '回到当前对话所属主会话' }, '跟随'),
        h('button', { type: 'button', className: 'dsh-wb-btn', onClick: () => { void refresh() }, disabled: refreshing, title: '刷新父会话目录与子会话投影' }, refreshing ? '刷新中…' : '刷新'),
        h('button', { type: 'button', className: 'dsh-wb-btn', onClick: toggleLayout, title: '切换单栏 / 双栏' }, parentState.layout === 'focus' ? '双栏' : '单栏'),
        h('button', {
          type: 'button', className: 'dsh-wb-btn', title: '在右侧栏打开紧凑工作台（不盖住主对话）',
          onClick: () => { if (!face.openWorkbenchTab()) setToast('当前宿主没有右侧栏页签服务'); },
        }, '侧栏打开'),
        h('button', { type: 'button', className: 'dsh-wb-btn dsh-wb-btn-primary', onClick: () => face.selectConversation() }, '返回主聊天'))),
    toast !== '' ? h('div', { className: 'dsh-wb-toast', role: 'alert' }, toast) : null,
    h('div', { className: 'dsh-wb-body' },
      h('aside', { className: 'dsh-wb-rail' },
        h('div', { className: 'dsh-wb-rail-head' },
          h('span', null, '子会话'),
          h('b', null, `${runningCount} 运行 / ${catalog.length} 总计`)),
        h('div', { className: 'dsh-wb-list' },
          catalog.length === 0 && archivedRows.length === 0
            ? h('div', { className: 'dsh-wb-empty' },
              h('b', null, parentId === '' ? '先打开一个对话' : '这个主会话还没有子会话'),
              parentId === '' ? '工作台会跟随当前主聊天；也可以在上方选择主会话。' : '在主聊天里用现有 subagent 工具派工后，这里会实时出现。')
            : catalog.map(entry => {
              const timing = childTiming(face, state, entry.id)
              const status = state.byId?.[entry.id]
              const tone = childTone(entry, timing, undefined)
              const isOpen = openIds.includes(entry.id)
              return h('button', {
                key: entry.id,
                type: 'button',
                className: 'dsh-wb-row',
                'data-open': isOpen ? 'true' : 'false',
                'data-active': parentState.activeId === entry.id ? 'true' : 'false',
                'data-external': entry.local ? 'false' : 'true',
                title: entry.local ? '在聚焦窗格打开；再次点击切换聚焦' : '外部子代理没有本地会话',
                onClick: () => selectChild(entry.id),
              },
              h(Dot, { tone }),
              h('div', { className: 'dsh-wb-row-main' },
                h('div', { className: 'dsh-wb-row-title' },
                  h('strong', null, entry.label),
                  h('span', { className: 'dsh-wb-badge', 'data-mode': entry.mode }, modeLabel(entry.mode))),
                h('div', { className: 'dsh-wb-row-meta' },
                  h('span', null, shortId(entry.id, 12)),
                  h('span', null, entry.activity === 'running' ? '运行中' : formatAge(entry.createdAt || status?.updatedAt)),
                  timing && typeof timing.settledMs === 'number' && timing.settledMs > 0
                    ? h('span', null, `${formatDuration(timing.settledMs)} 累计`)
                    : null)))
            }),
          archivedRows.length > 0
            ? h('div', { className: 'dsh-wb-archived-head' }, `已归档 · ${archivedRows.length}`)
            : null,
          archivedRows.length > 0
            ? h('div', { className: 'dsh-wb-archived-list' },
              archivedRows.map(entry => h('div', {
                key: entry.id,
                className: 'dsh-wb-archived-row',
                'data-session-id': entry.id,
                title: `${entry.label}（已归档，可恢复）`,
              },
              h(Dot, { tone: 'muted' }),
              h('span', null, entry.label),
              h('button', {
                type: 'button', className: 'dsh-wb-btn', title: '恢复这个子会话（归档可逆）',
                onClick: () => { void restoreChild(entry) },
              }, '恢复'))))
            : null),
        h('div', { className: 'dsh-wb-rail-foot' },
          '唯一来源：宿主 subagentCatalog / 原生子会话。工作台不派工、不新建主聊天，也不注入工具。')),
      h('main', { className: 'dsh-wb-main' },
        h('div', { className: 'dsh-wb-tabs' },
          paneEntries.length === 0
            ? h('span', { className: 'dsh-wb-pane-meta' }, '未打开子会话')
            : paneEntries.map(pane => h('button', {
              key: pane.id,
              type: 'button',
              className: 'dsh-wb-tab',
              'data-active': parentState.activeId === pane.id ? 'true' : 'false',
              title: pane.entry?.label || pane.id,
              onClick: () => selectChild(pane.id),
            }, h(Dot, { tone: pane.entry?.activity === 'running' ? 'ok' : 'muted' }), h('span', null, pane.entry?.label || shortId(pane.id))))),
        h('div', { className: 'dsh-wb-panes', 'data-layout': parentState.layout },
          panes))))
}

// ---- plugin face / registration -------------------------------------------------

function createFace(ctx) {
  let archive
  const face = {
    get archive() { return archive ??= new ArchiveStore(face) },
    listSnapshot: () => ctx.sessions.list.getSnapshot(),
    subscribeList: listener => ctx.sessions.list.subscribe(listener),
    subagentAddress: id => {
      try { return ctx.sessions.subagentAddress?.(id) } catch (_error) { return undefined }
    },
    rootOf: sessionId => {
      const state = ctx.sessions.list.getSnapshot()
      return rootSessionId(sessionId, id => ({
        parentId: state.byId[id]?.parentId,
        address: face.subagentAddress(id),
      }))
    },
    retain: address => {
      if (typeof ctx.sessions.retain === 'function') {
        return ctx.sessions.retain(address, { source: RETAIN_SOURCE })
      }
      // Older client generations expose only a borrowed binding. It works
      // while another view already retains the child; otherwise the pane
      // reports the exact missing-API error instead of silently opening a new
      // chat.
      const childId = typeof address === 'string' ? address : address?.childSessionId
      const binding = typeof ctx.sessions.binding === 'function' ? ctx.sessions.binding(childId) : undefined
      if (binding === undefined || binding === null) {
        throw new Error('当前宿主没有 sessions.retain，且没有可借用的子会话 binding')
      }
      return { binding, ready: Promise.resolve(binding), release() {} }
    },
    refreshProjections: id => {
      if (typeof id !== 'string' || id === '') return Promise.resolve()
      try {
        if (typeof ctx.sessions.refreshProjections === 'function') {
          return Promise.resolve(ctx.sessions.refreshProjections(id))
        }
        if (typeof ctx.sessions.refreshSubagents === 'function') {
          return Promise.resolve(ctx.sessions.refreshSubagents(id))
        }
        return Promise.resolve()
      } catch (error) { return Promise.reject(error) }
    },
    selectConversation: () => {
      const layout = ctx.get?.('layout')
      if (layout?.selectPanel) layout.selectPanel(null)
    },
    selectPanel: id => {
      const layout = ctx.get?.('layout')
      if (layout?.selectPanel) { layout.selectPanel(id); return true }
      return false
    },
    async openSession(address) {
      try {
        const workspace = ctx.get?.('uiWorkspace')
        if (workspace?.openSession) {
          await workspace.openSession(address)
          face.selectConversation()
          return { ok: true }
        }
        const childId = typeof address === 'string' ? address : address?.childSessionId
        if (ctx.sessions.openSubagent && typeof address === 'object') {
          await ctx.sessions.openSubagent(address)
          face.selectConversation()
          return { ok: true }
        }
        if (ctx.sessions.open && childId) {
          await ctx.sessions.open(childId)
          face.selectConversation()
          return { ok: true }
        }
        return { ok: false, error: '当前宿主没有可用的会话导航接口' }
      } catch (error) {
        return { ok: false, error: normalizeError(error) }
      }
    },
    async openSidebar(address) {
      try {
        const sidebar = ctx.sidebarRight ?? ctx.get?.('sidebarRight')
        const tabs = ctx.sidebarRightTabs ?? ctx.get?.('sidebarRightTabs')
        if (!sidebar?.openResource) return { ok: false, error: '当前宿主没有右侧栏服务' }
        if (tabs?.candidates) {
          const candidates = tabs.candidates(subagentChatAddress(address))
          if (!candidates || candidates.length === 0) return { ok: false, error: '宿主未认领 subagentchat 标签' }
        }
        sidebar.openResource(subagentChatAddress(address), { kind: 'subagentchat' })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: normalizeError(error) }
      }
    },
    /** Open the compact workbench as a right-sidebar page tab; false when the host cannot. */
    openWorkbenchTab() {
      try {
        const sidebar = ctx.sidebarRight ?? ctx.get?.('sidebarRight')
        if (!sidebar || typeof sidebar.openTab !== 'function') return false
        const tabs = ctx.sidebarRightTabs ?? ctx.get?.('sidebarRightTabs')
        if (tabs !== undefined && tabs !== null && typeof tabs.get === 'function'
          && tabs.get(WORKBENCH_TAB_KIND) === undefined) return false
        sidebar.openTab(WORKBENCH_TAB_KIND)
        return true
      } catch (error) {
        console.warn('[agent-workbench] Could not open the dock:', normalizeError(error))
        return false
      }
    },
    /** Workspace list snapshot, or null when the host does not publish one. */
    workspaceSnapshot() {
      try {
        const workspaces = ctx.workspaces ?? ctx.get?.('workspaces')
        const list = workspaces && workspaces.list
        return list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null
      } catch (_error) {
        return null
      }
    },
    subscribeWorkspaces(listener) {
      try {
        const workspaces = ctx.workspaces ?? ctx.get?.('workspaces')
        const list = workspaces && workspaces.list
        return list && typeof list.subscribe === 'function' ? list.subscribe(listener) : () => {}
      } catch (_error) {
        return () => {}
      }
    },
    /** Archive through the Workspace service; `missing` means this host has no archive API. */
    async archiveSession(sessionId, options) {
      try {
        const workspaces = ctx.workspaces ?? ctx.get?.('workspaces')
        if (!workspaces || typeof workspaces.archiveSession !== 'function') {
          return { ok: false, missing: true, error: '当前宿主没有工作区归档服务' }
        }
        const result = await workspaces.archiveSession(sessionId, options)
        return result?.ok === false ? { ok: false, error: normalizeError(result.error) } : { ok: true }
      } catch (error) {
        return { ok: false, error: normalizeError(error) }
      }
    },
    async unarchiveSession(sessionId) {
      try {
        const workspaces = ctx.workspaces ?? ctx.get?.('workspaces')
        if (!workspaces || typeof workspaces.unarchiveSession !== 'function') {
          return { ok: false, missing: true, error: '当前宿主没有恢复接口，请在工作区恢复这个会话。' }
        }
        const result = await workspaces.unarchiveSession(sessionId)
        return result?.ok === false ? { ok: false, error: normalizeError(result.error) } : { ok: true }
      } catch (error) {
        return { ok: false, error: normalizeError(error) }
      }
    },
    /** Cancel one child through a bounded retain, releasing the reference afterwards. */
    async cancelChild(address) {
      try {
        if (typeof ctx.sessions.using === 'function') {
          return await ctx.sessions.using(
            address,
            { source: RETAIN_SOURCE },
            reference => reference.binding.session.cancel(),
          )
        }
        const reference = face.retain(address)
        try {
          await reference.ready
          return await reference.binding.session.cancel()
        } finally {
          try { reference.release?.() } catch (_error) { /* best effort */ }
        }
      } catch (error) {
        return { ok: false, error: normalizeError(error) }
      }
    },
  }
  return face
}

function HeaderAction({ sessionId, face }) {
  const seen = () => {
    setCurrentSession(face.rootOf(sessionId) || sessionId)
    face.refreshProjections(face.rootOf(sessionId) || sessionId).catch(() => {})
  }
  useEffect(() => {
    seen()
  }, [sessionId, face])
  return h('button', {
    type: 'button',
    className: 'dsh-wb-header-btn',
    title: '在右侧栏打开代理工作台（当前主会话的子会话）',
    onClick: () => {
      seen()
      face.openWorkbenchTab()
    },
  },
  h('span', { className: 'dsh-wb-header-glyph', 'aria-hidden': 'true' }, '◫'),
  h('span', null, '工作台'))
}

function WorkbenchLauncher({ wide, face }) {
  return h('button', {
    type: 'button',
    className: 'dsh-wb-header-btn',
    'aria-label': '代理工作台',
    title: '在右侧栏打开代理工作台',
    onClick: () => { face.openWorkbenchTab() },
  }, h('span', { 'aria-hidden': 'true' }, '◫'), wide ? h('span', null, '代理工作台') : null)
}

/**
 * Stage-one tab-type registration. `id` is the globally unique implementation
 * identity (also the body/title seat key); `kind` is what `openTab` names.
 */
function registerWorkbenchTab(ctx) {
  let tabs
  try { tabs = ctx.sidebarRightTabs ?? ctx.get?.('sidebarRightTabs') } catch (_error) { tabs = undefined }
  if (tabs === undefined || tabs === null || typeof tabs.register !== 'function') return
  const register = () => tabs.register({
    id: WORKBENCH_ID,
    kind: WORKBENCH_TAB_KIND,
    priority: 'extension',
    keepMounted: true,
    title: () => '代理工作台',
    guide: [{
      id: 'agent-workbench',
      order: 60,
      title: () => '代理工作台',
      description: () => '管理当前主会话的子会话',
    }],
  })
  try {
    if (typeof ctx.effect === 'function') ctx.effect(register, 'agent-workbench: right-sidebar tab type')
    else register()
  } catch (error) {
    console.warn('[agent-workbench] right-sidebar tab type registration failed; the main panel stays available', error)
  }
}

function applyWorkbench(ctx) {
  installStyle()
  const face = createFace(ctx)
  const injectFace = () => ({ face })
  registerWorkbenchTab(ctx)
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: WORKBENCH_ID,
    inject: injectFace,
  }, DockBody))
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action', id: WORKBENCH_ID, order: 60, inject: injectFace,
  }, WorkbenchLauncher))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: WORKBENCH_ID,
    children: { 'dsh-workbench.session': { kind: 'list', scope: 'session' } },
    inject: injectFace,
  }, Workbench))
  // Replace the stock catalog button while keeping its plugin's native sidebar chat.
  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: 'subagent-catalog', priority: -2, order: 30,
    inject: () => ({ face }),
  }, HeaderAction))
}


