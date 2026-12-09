import { countWords } from '../grading/normalize';
import type { Settings } from '../storage/settings';
import { formatTime, h, plural } from './dom';
import type { RecallSession, SessionState } from './session';
import css from './styles.css?inline';
import { aiView } from '../ai/render';
import { errorView, loadingView, recallView, reviewView, type RecallViewRefs } from './views';

/** The Docs element that holds the page canvas. The only Docs selector we rely on (plan §2.2). */
export const DOCS_EDITOR_SELECTOR = '.kix-appview-editor';
const HOST_ID = 'doiremember-root';
/** Stopped at the cover so Docs' document-level handlers never see our typing. */
const STOP_EVENTS = [
  'keydown',
  'keyup',
  'keypress',
  'input',
  'beforeinput',
  'paste',
  'copy',
  'cut',
];

export interface OverlayOptions {
  getSettings: () => Settings;
  targetSelector?: string;
}

/**
 * Cover + recall/review UI in a Shadow DOM host on the top document. It only renders
 * the RecallSession's state; behaviour lives in the session.
 */
export class Overlay {
  private host: HTMLElement | null = null;
  private cover!: HTMLElement;
  private panel!: HTMLElement;
  private badge!: HTMLElement;
  private pill!: HTMLButtonElement;
  private viewKey = '';
  private returnFocus: HTMLElement | null = null;
  private aiSlot: HTMLElement | null = null;
  /** The AI state last drawn into aiSlot (undefined = nothing drawn yet). */
  private aiShown: SessionState['ai'] | undefined = undefined;
  private recallRefs: RecallViewRefs | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private observed: Element | null = null;
  private cleanups: (() => void)[] = [];

  constructor(
    private readonly session: RecallSession,
    private readonly opts: OverlayOptions,
  ) {}

  /** The shadow root, for tests. */
  get root(): ShadowRoot | null {
    return this.host?.shadowRoot ?? null;
  }

  mount(parent: HTMLElement = document.documentElement): void {
    if (this.host) return;
    document.getElementById(HOST_ID)?.remove();
    const host = h('div', { id: HOST_ID });
    const root = host.attachShadow({ mode: 'open' });
    root.appendChild(h('style', { text: css }));

    this.panel = h('div', { class: 'dir-panel' });
    this.badge = h('div', { class: 'dir-peek-badge', role: 'status' });
    this.cover = h(
      'div',
      {
        class: 'dir-cover',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'DoIRemember recall',
        hidden: true,
      },
      this.panel,
      this.badge,
    );
    this.pill = h('button', {
      class: 'dir-pill',
      title: 'Cover the doc and recall it (Alt+Shift+R)',
      onclick: () => void this.session.open(),
      text: 'Recall',
    });
    root.append(this.cover, this.pill);
    parent.appendChild(host);
    this.host = host;

    for (const type of STOP_EVENTS) this.cover.addEventListener(type, (e) => e.stopPropagation());
    this.cover.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.wirePeekButton();

    const onResize = () => this.layout();
    window.addEventListener('resize', onResize);
    this.cleanups.push(() => window.removeEventListener('resize', onResize));
    if (typeof ResizeObserver !== 'undefined') this.resizeObserver = new ResizeObserver(onResize);

    this.cleanups.push(this.session.subscribe((s) => this.render(s)));
    this.render(this.session.state);
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    this.resizeObserver?.disconnect();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    this.host?.remove();
    this.host = null;
  }

  /** Re-apply settings that change the look (cover style, pill, hints). */
  applySettings(): void {
    if (this.host) this.render(this.session.state, true);
  }

  private get settings(): Settings {
    return this.opts.getSettings();
  }

  /** Place the cover over the Docs editor area, or the whole viewport as a fallback. */
  layout(): void {
    if (!this.host) return;
    const target = document.querySelector(this.opts.targetSelector ?? DOCS_EDITOR_SELECTOR);
    if (target !== this.observed && this.resizeObserver) {
      this.resizeObserver.disconnect();
      if (target) this.resizeObserver.observe(target);
      this.observed = target;
    }
    const r = target?.getBoundingClientRect();
    const style = this.cover.style;
    if (r && r.width > 200 && r.height > 150) {
      style.top = `${r.top}px`;
      style.left = `${r.left}px`;
      style.width = `${r.width}px`;
      style.height = `${r.height}px`;
    } else {
      style.top = '0';
      style.left = '0';
      style.width = '100vw';
      style.height = '100vh';
    }
  }

  private render(s: Readonly<SessionState>, force = false): void {
    if (!this.host) return;
    const visible = s.mode !== 'off';
    const wasHidden = this.cover.hidden;
    const seeThrough = s.peeking || s.showingDoc;
    const wasSeeThrough = this.cover.classList.contains('dir-see-through');
    this.cover.hidden = !visible;
    // Blur only while typing: the results have small text that needs a solid background.
    this.cover.classList.toggle(
      'dir-blur',
      this.settings.coverStyle === 'blur' && s.mode === 'recall',
    );
    this.cover.classList.toggle('dir-see-through', seeThrough);
    this.pill.hidden = visible || !this.settings.showPill;
    this.renderBadge(s);
    if (visible && wasHidden) {
      // Remember where focus was (in Docs: its typing frame) to give it back on close.
      const active = document.activeElement;
      this.returnFocus = active instanceof HTMLElement && active !== this.host ? active : null;
      this.layout();
    }
    if (!visible && !wasHidden) {
      const back = this.returnFocus;
      this.returnFocus = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
    }
    // The panel is hidden while the doc shows through, which drops keyboard focus out of
    // the overlay (Esc / Shift+Tab would then go to the page). Keep focus with us.
    if (visible && seeThrough !== wasSeeThrough) {
      if (s.showingDoc) this.badge.querySelector('button')?.focus();
      else if (!seeThrough) this.focusView(s);
    }

    const key = [
      s.mode,
      s.scopeId,
      s.error,
      s.result?.overall,
      s.docTitle,
      s.source,
      s.sections.length,
    ].join('|');
    if (force || key !== this.viewKey) {
      this.viewKey = key;
      this.renderView(s);
    } else {
      this.updateLive(s);
    }
    if (s.ai !== this.aiShown) this.renderAi(s);

    const ticking = s.mode === 'recall';
    if (ticking && !this.ticker) {
      this.ticker = setInterval(() => this.updateLive(this.session.state), 500);
    } else if (!ticking && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  private renderBadge(s: Readonly<SessionState>): void {
    this.badge.replaceChildren();
    if (s.peeking) {
      this.badge.append('Peeking. Let go to hide the doc.');
    } else if (s.showingDoc) {
      this.badge.append(
        'Showing the doc',
        h('button', {
          class: 'dir-btn',
          onclick: () => this.session.toggleShowDoc(),
          text: 'Back to results',
        }),
      );
    }
  }

  private renderView(s: Readonly<SessionState>): void {
    this.recallRefs = null;
    this.aiSlot = null;
    this.aiShown = undefined;
    let view: HTMLElement;
    switch (s.mode) {
      case 'off':
        this.panel.replaceChildren();
        return;
      case 'loading':
        view = loadingView();
        break;
      case 'error':
        view = errorView(this.session);
        break;
      case 'recall':
        this.recallRefs = recallView(this.session, this.settings);
        view = this.recallRefs.root;
        break;
      case 'review':
        view = s.result ? reviewView(this.session, s.result) : loadingView();
        break;
    }
    this.panel.replaceChildren(view);
    this.aiSlot = view.querySelector<HTMLElement>('.dir-ai-slot');
    this.renderAi(s);
    this.cover.scrollTop = 0;
    this.focusView(s);
  }

  private focusView(s: Readonly<SessionState>): void {
    if (this.recallRefs) {
      const ta = this.recallRefs.textarea;
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    } else if (s.mode === 'review') {
      (this.panel.firstElementChild as HTMLElement | null)?.focus();
    }
  }

  /** Draw the AI check into its slot without rebuilding the rest of the results. */
  private renderAi(s: Readonly<SessionState>): void {
    this.aiShown = s.ai;
    if (!this.aiSlot) return;
    this.aiSlot.replaceChildren(
      aiView(s.ai, {
        prefix: 'dir-',
        canRun: this.settings.aiEnabled && this.session.canRunAi,
        onRun: () => void this.session.runAi(),
      }) ?? '',
    );
  }

  private updateLive(s: Readonly<SessionState>): void {
    const r = this.recallRefs;
    if (!r) return;
    r.timer.textContent = formatTime(this.session.elapsedMs);
    r.words.textContent = plural(countWords(s.draft), 'word');
    r.peeks.textContent = plural(s.peeks, 'peek');
  }

  private onKeyDown(e: KeyboardEvent): void {
    const s = this.session.state;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (s.showingDoc) this.session.toggleShowDoc();
      else void this.session.close();
      return;
    }
    const inRecallBox = s.mode === 'recall' && e.target === this.recallRefs?.textarea;
    if (inRecallBox && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void this.session.check();
      return;
    }
    const plainTab = e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey;
    if (inRecallBox && plainTab && !e.shiftKey) {
      e.preventDefault();
      if (this.settings.tabBehavior === 'check') void this.session.check();
      else this.insertTab(e.target as HTMLTextAreaElement);
      return;
    }
    // Shift+Tab = "Keep editing", but only from the results themselves (where focus lands
    // after Check), so keyboard users can still step back through the buttons.
    const onResults =
      e.target instanceof HTMLElement && e.target.classList.contains('dir-review-view');
    if (s.mode === 'review' && plainTab && e.shiftKey && onResults) {
      e.preventDefault();
      this.session.backToRecall();
      return;
    }
    if (plainTab) this.trapTab(e);
  }

  /** The cover is a modal dialog: Tab and Shift+Tab cycle inside it, never into the page. */
  private trapTab(e: KeyboardEvent): void {
    const items = [
      ...this.cover.querySelectorAll<HTMLElement>(
        'button, select, textarea, input, summary, [href], [tabindex="0"]',
      ),
    ].filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = this.root?.activeElement ?? null;
    const outside = !active || !items.includes(active as HTMLElement);
    if (e.shiftKey && (active === first || outside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || outside)) {
      e.preventDefault();
      first.focus();
    }
  }

  private insertTab(ta: HTMLTextAreaElement): void {
    const { selectionStart: a, selectionEnd: b, value } = ta;
    ta.value = `${value.slice(0, a)}\t${value.slice(b)}`;
    ta.setSelectionRange(a + 1, a + 1);
    this.session.setDraft(ta.value);
  }

  /** "Hold to peek": pointer or Space/Enter held on the button shows the doc until released. */
  private wirePeekButton(): void {
    const isPeekBtn = (t: EventTarget | null) =>
      t instanceof HTMLElement && t.dataset.action === 'peek';
    const end = () => this.session.endPeek();
    this.cover.addEventListener('pointerdown', (e) => {
      if (!isPeekBtn(e.target)) return;
      e.preventDefault();
      this.session.startPeek();
    });
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    this.cleanups.push(() => {
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', end);
    });
    this.cover.addEventListener('keydown', (e) => {
      if (isPeekBtn(e.target) && (e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        this.session.startPeek();
      }
    });
    this.cover.addEventListener('keyup', (e) => {
      if (isPeekBtn(e.target) && (e.key === ' ' || e.key === 'Enter')) this.session.endPeek();
    });
  }
}
