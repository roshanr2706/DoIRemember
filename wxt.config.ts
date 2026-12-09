import { defineConfig } from 'wxt';

// See plan.md §2.4 for why permissions are kept this small.
export default defineConfig({
  srcDir: 'src',
  manifest: {
    name: 'DoIRemember',
    description:
      'Active recall for Google Docs: cover the doc, type what you remember, get graded.',
    permissions: ['sidePanel', 'storage', 'activeTab'],
    host_permissions: ['https://docs.google.com/*'],
    optional_host_permissions: ['https://api.deepseek.com/*'],
    action: { default_title: 'Open DoIRemember' },
    commands: {
      'toggle-recall': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: 'Cover the doc and start recall (or close it)',
      },
      peek: {
        suggested_key: { default: 'Alt+Shift+P' },
        description: 'Peek at the doc while recalling',
      },
    },
  },
});
