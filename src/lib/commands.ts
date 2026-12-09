import { parseDocUrl } from './docs/docId';
import { messageForCommand, type ContentMessage } from './messaging';

export interface TabLike {
  id?: number;
  /** Only visible for tabs we have host permission for (docs.google.com). */
  url?: string;
}

export interface CommandDeps {
  sendToTab: (tabId: number, msg: ContentMessage) => Promise<unknown>;
  getActiveTab: () => Promise<TabLike | undefined>;
}

export type RouteResult = 'sent' | 'unknown-command' | 'no-tab' | 'not-docs' | 'no-receiver';

/**
 * Send a keyboard shortcut to the Docs tab it was pressed in. Anything that isn't a
 * Google Doc is ignored. 'no-receiver' means the content script isn't running in
 * that tab (e.g. the tab was open before the extension was installed or updated).
 */
export async function routeCommand(
  command: string,
  tab: TabLike | undefined,
  deps: CommandDeps,
): Promise<RouteResult> {
  const msg = messageForCommand(command);
  if (!msg) return 'unknown-command';
  const target = tab?.id !== undefined ? tab : await deps.getActiveTab();
  if (target?.id === undefined) return 'no-tab';
  if (!target.url || !parseDocUrl(target.url)) return 'not-docs';
  try {
    await deps.sendToTab(target.id, msg);
    return 'sent';
  } catch {
    return 'no-receiver';
  }
}
