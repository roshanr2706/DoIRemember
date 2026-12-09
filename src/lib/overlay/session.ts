import type { AiInput } from '../ai/prompt';
import { detectSpan, type DetectedSpan } from '../grading/detectSpan';
import { gradeRecall } from '../grading/grade';
import type { GradeResult } from '../grading/types';
import type { LoadedDoc } from '../docs/docCache';
import { DocLoadError } from '../docs/exportFetch';
import { scopeText, sectionOptions } from '../docs/parseExport';
import type { DocModel, SectionOption } from '../docs/types';
import { addAttempt, type Attempt } from '../storage/history';
import type { Settings } from '../storage/settings';
import type { KeyValueStore } from '../storage/store';
import type { AiCheckReply, AiState } from '../messaging';

import { AUTO_SCOPE, AUTO_SCOPE_LABEL } from './scope';

export { AUTO_SCOPE, AUTO_SCOPE_LABEL };

export type Mode = 'off' | 'loading' | 'error' | 'recall' | 'review';

export interface SessionState {
  mode: Mode;
  /** Doc visible temporarily during recall (counts as a peek). */
  peeking: boolean;
  /** Doc visible during review ("Show doc"; not a peek). */
  showingDoc: boolean;
  docTitle: string;
  sections: SectionOption[];
  /** null = whole doc, AUTO_SCOPE = detected from the recall, else a section id. */
  scopeId: string | null;
  draft: string;
  peeks: number;
  result: GradeResult | null;
  error: string | null;
  source: 'export' | 'paste' | null;
  /** AI check for the results being shown (null = not run). */
  ai: AiState | null;
  /** With AUTO_SCOPE, the passage found at check time (null = none found: whole doc). */
  detected: DetectedSpan | null;
}

export interface SessionDeps {
  /** Stable key for the doc (its id); used for drafts and history. */
  docKey: string;
  store: KeyValueStore;
  loadDoc: (refresh: boolean) => Promise<LoadedDoc>;
  savePasted: (text: string) => Promise<LoadedDoc>;
  getSettings: () => Settings;
  now?: () => number;
  /** Debounce for saving the draft while typing. */
  saveDelayMs?: number;
  /** Ask the background to run the AI check. Absent = AI check unavailable. */
  runAi?: (input: AiInput) => Promise<AiCheckReply>;
}

interface SavedDraft {
  text: string;
  elapsedMs: number;
  peeks: number;
}

type Listener = (state: Readonly<SessionState>) => void;

/**
 * The recall session for one doc: mode switching, timer, peeks, draft persistence,
 * grading and history. No DOM: the overlay renders whatever state this emits.
 */
export class RecallSession {
  private s: SessionState = {
    mode: 'off',
    peeking: false,
    showingDoc: false,
    docTitle: '',
    sections: [],
    scopeId: null,
    draft: '',
    peeks: 0,
    result: null,
    detected: null,
    error: null,
    source: null,
    ai: null,
  };
  /** Bumped whenever the results change, so a late AI answer for old results is dropped. */
  private aiToken = 0;
  private model: DocModel | null = null;
  private elapsedBase = 0;
  private runningSince: number | null = null;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private peekTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: SessionDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  get docKey(): string {
    return this.deps.docKey;
  }

  get state(): Readonly<SessionState> {
    return this.s;
  }

  /** Milliseconds spent in recall for the current attempt. */
  get elapsedMs(): number {
    return this.elapsedBase + (this.runningSince !== null ? this.now() - this.runningSince : 0);
  }

  get scopeLabel(): string {
    if (this.s.scopeId === null) return 'Whole doc';
    if (this.s.scopeId === AUTO_SCOPE) return AUTO_SCOPE_LABEL;
    return this.s.sections.find((o) => o.id === this.s.scopeId)?.label ?? 'Section';
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<SessionState>): void {
    this.s = { ...this.s, ...patch };
    for (const fn of this.listeners) fn(this.s);
  }

  private startTimer(): void {
    if (this.runningSince === null) this.runningSince = this.now();
  }

  private stopTimer(): void {
    if (this.runningSince !== null) {
      this.elapsedBase += this.now() - this.runningSince;
      this.runningSince = null;
    }
  }

  private draftKey(): string {
    return `draft:${this.deps.docKey}:${this.s.scopeId ?? 'all'}`;
  }

  private async restoreDraft(): Promise<void> {
    const saved = await this.deps.store.get<SavedDraft>(this.draftKey());
    this.elapsedBase = saved?.elapsedMs ?? 0;
    this.runningSince = null;
    this.set({ draft: saved?.text ?? '', peeks: saved?.peeks ?? 0, result: null });
  }

  /** Write the draft now (also called on close and scope change). */
  async saveDraft(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.s.result) return; // graded drafts are not kept
    if (!this.s.draft && this.s.peeks === 0 && this.elapsedMs === 0) {
      await this.deps.store.remove([this.draftKey()]);
      return;
    }
    const d: SavedDraft = { text: this.s.draft, elapsedMs: this.elapsedMs, peeks: this.s.peeks };
    await this.deps.store.set(this.draftKey(), d);
  }

  private applyDoc(doc: LoadedDoc): void {
    this.model = doc.model;
    const sections = sectionOptions(doc.model);
    const scopeId = this.validScope(this.s.scopeId, sections);
    this.set({ docTitle: doc.model.title, sections, scopeId, source: doc.source, error: null });
  }

  /** `cover` false: load quietly (no loading/error cover), e.g. for the side panel. */
  private async load(refresh: boolean, cover = true): Promise<boolean> {
    this.set(cover ? { mode: 'loading', error: null } : { error: null });
    try {
      this.applyDoc(await this.deps.loadDoc(refresh));
      return true;
    } catch (e) {
      const message =
        e instanceof DocLoadError ? e.message : 'Something went wrong reading this doc.';
      this.set(cover ? { mode: 'error', error: message } : { error: message });
      return false;
    }
  }

  /** Load the doc text without covering it, so its title and sections are known. */
  async prepare(): Promise<void> {
    if (!this.model && this.s.mode === 'off') await this.load(false, false);
  }

  /** Cover the doc and start (or resume) recall. */
  async open(): Promise<void> {
    if (this.s.mode !== 'off' && this.s.mode !== 'error') return;
    if (!this.model && !(await this.load(false))) return;
    await this.restoreDraft();
    this.set({ mode: 'recall', peeking: false, showingDoc: false });
    this.startTimer();
  }

  async close(): Promise<void> {
    if (this.s.mode === 'off') return;
    this.stopTimer();
    this.endPeek();
    await this.saveDraft();
    this.aiToken++;
    this.set({ mode: 'off', showingDoc: false, result: null, ai: null });
  }

  async toggle(): Promise<void> {
    if (this.s.mode === 'off' || this.s.mode === 'error') await this.open();
    else await this.close();
  }

  /** Reload the doc text (Refresh). Keeps the draft. */
  async refresh(): Promise<void> {
    const wasOpen = this.s.mode !== 'off';
    this.stopTimer();
    await this.saveDraft();
    if (!(await this.load(true, wasOpen))) return;
    await this.restoreDraft();
    this.set({ mode: wasOpen ? 'recall' : 'off' });
    if (wasOpen) this.startTimer();
  }

  /** Paste fallback: use this text as the source for this doc. */
  async usePastedText(text: string): Promise<void> {
    if (!text.trim()) return;
    this.applyDoc(await this.deps.savePasted(text));
    await this.restoreDraft();
    this.set({ mode: 'recall' });
    this.startTimer();
  }

  setDraft(text: string): void {
    this.set({ draft: text });
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveDraft(), this.deps.saveDelayMs ?? 600);
  }

  async setScope(scopeId: string | null): Promise<void> {
    if (scopeId === this.s.scopeId) return;
    await this.saveDraft();
    this.aiToken++;
    this.set({ scopeId, ai: null, detected: null });
    await this.restoreDraft();
    if (this.s.mode === 'review') this.set({ mode: 'recall' });
    if (this.s.mode === 'recall') this.startTimer();
  }

  /** Show the doc while held. Each peek counts once. */
  startPeek(): void {
    if (this.s.mode !== 'recall' || this.s.peeking) return;
    this.set({ peeking: true, peeks: this.s.peeks + 1 });
  }

  endPeek(): void {
    if (this.peekTimer) clearTimeout(this.peekTimer);
    this.peekTimer = null;
    if (this.s.peeking) this.set({ peeking: false });
  }

  /** Timed peek, for the keyboard shortcut (chrome.commands has no key-up). */
  peekFor(ms = 2500): void {
    this.startPeek();
    if (!this.s.peeking) return;
    if (this.peekTimer) clearTimeout(this.peekTimer);
    this.peekTimer = setTimeout(() => this.endPeek(), ms);
  }

  /** With AUTO_SCOPE in review: which passage was graded, in words. */
  get detectedNote(): string | null {
    if (this.s.scopeId !== AUTO_SCOPE || !this.s.result) return null;
    const d = this.s.detected;
    if (!d)
      return "Couldn't tell which part this is about, so it was graded against the whole doc.";
    if (d.firstLine === 0 && d.lastLine === d.totalLines - 1)
      return 'Graded against the whole doc.';
    const which =
      d.firstLine === d.lastLine
        ? `paragraph ${d.firstLine + 1}`
        : `paragraphs ${d.firstLine + 1}-${d.lastLine + 1}`;
    return `Graded against ${which} of ${d.totalLines}.`;
  }

  /** The text being graded against, for the current scope. */
  sourceText(): string {
    if (!this.model) return '';
    if (this.s.scopeId === AUTO_SCOPE) return this.s.detected?.text ?? scopeText(this.model, null);
    return scopeText(this.model, this.s.scopeId);
  }

  private validScope(id: string | null, sections = this.s.sections): string | null {
    return id === AUTO_SCOPE || sections.some((o) => o.id === id) ? id : null;
  }

  /** With AUTO_SCOPE: find the passage `recall` is about (null = use the whole doc). */
  private detectFor(scopeId: string | null, recall: string): DetectedSpan | null {
    if (scopeId !== AUTO_SCOPE || !this.model) return null;
    return detectSpan(scopeText(this.model, null), recall);
  }

  /** Grade the current draft and switch to review. */
  async check(): Promise<GradeResult | null> {
    if (this.s.mode !== 'recall') return null;
    this.endPeek();
    this.stopTimer();
    const settings = this.deps.getSettings();
    this.set({ detected: this.detectFor(this.s.scopeId, this.s.draft) });
    const result = gradeRecall(this.sourceText(), this.s.draft, {
      strictness: settings.strictness,
      peeks: this.s.peeks,
      peekPenalty: settings.peekPenalty,
    });
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this.deps.store.remove([this.draftKey()]);
    this.set({ mode: 'review', result, showingDoc: false, ai: null });
    this.aiToken++;
    if (settings.aiEnabled && result.band !== 'empty') void this.runAi();
    if (result.band !== 'empty') {
      await addAttempt(this.deps.store, this.deps.docKey, {
        at: this.now(),
        scopeId: this.s.scopeId,
        scopeLabel: this.scopeLabel,
        overall: result.overall,
        coverage: result.coverage,
        accuracy: result.accuracy,
        band: result.band,
        elapsedMs: this.elapsedMs,
        peeks: this.s.peeks,
        strictness: settings.strictness,
        recall: this.s.draft,
      });
    }
    return result;
  }

  /** From review back to editing the same attempt (Shift+Tab). */
  backToRecall(): void {
    if (this.s.mode !== 'review') return;
    this.aiToken++;
    this.set({ mode: 'recall', result: null, showingDoc: false, ai: null });
    this.startTimer();
  }

  /** Start a fresh attempt on the same scope. */
  async tryAgain(): Promise<void> {
    this.elapsedBase = 0;
    this.runningSince = null;
    await this.deps.store.remove([this.draftKey()]);
    this.aiToken++;
    this.set({
      ai: null,
      mode: 'recall',
      draft: '',
      peeks: 0,
      result: null,
      showingDoc: false,
      peeking: false,
    });
    this.startTimer();
  }

  toggleShowDoc(): void {
    if (this.s.mode === 'review') this.set({ showingDoc: !this.s.showingDoc });
  }

  /** Whether an AI check can run (results shown and the background is reachable). */
  get canRunAi(): boolean {
    return !!this.deps.runAi && this.s.mode === 'review' && !!this.s.result;
  }

  /** Run the AI check on the results being shown. The local grade is already visible. */
  async runAi(): Promise<void> {
    const result = this.s.result;
    if (!this.deps.runAi || this.s.mode !== 'review' || !result) return;
    if (this.s.ai?.status === 'loading') return;
    const token = ++this.aiToken;
    this.set({ ai: { status: 'loading' } });
    let reply: AiCheckReply;
    try {
      reply = await this.deps.runAi({
        source: this.sourceText(),
        recall: this.s.draft,
        local: { overall: result.overall, coverage: result.coverage, accuracy: result.accuracy },
        detail: this.deps.getSettings().aiDetail,
      });
    } catch {
      reply = { ok: false, error: 'Could not reach the AI check. Reload the page and try again.' };
    }
    if (token !== this.aiToken) return; // results changed meanwhile
    this.set({
      ai: reply.ok
        ? { status: 'done', report: reply.report }
        : { status: 'error', error: reply.error },
    });
  }

  /**
   * Show a past attempt (from history) in the review view, re-graded against the doc's
   * current text with the strictness it was graded with. Not saved to history again.
   * Any in-progress draft stays saved in storage and comes back on the next open.
   */
  async showAttempt(a: PastAttempt): Promise<void> {
    if (this.s.mode === 'recall') {
      this.stopTimer();
      await this.saveDraft();
    }
    this.endPeek();
    if (!this.model && !(await this.load(false))) return;
    const scopeId = this.validScope(a.scopeId);
    this.elapsedBase = a.elapsedMs;
    this.runningSince = null;
    const detected = this.detectFor(scopeId, a.recall);
    const result = gradeRecall(
      detected?.text ?? scopeText(this.model!, scopeId === AUTO_SCOPE ? null : scopeId),
      a.recall,
      {
        strictness: a.strictness,
        peeks: a.peeks,
        peekPenalty: this.deps.getSettings().peekPenalty,
      },
    );
    this.aiToken++;
    this.set({
      ai: null,
      mode: 'review',
      scopeId,
      detected,
      draft: a.recall,
      peeks: a.peeks,
      result,
      showingDoc: false,
    });
  }
}

export type PastAttempt = Pick<
  Attempt,
  'recall' | 'scopeId' | 'peeks' | 'elapsedMs' | 'strictness'
>;
