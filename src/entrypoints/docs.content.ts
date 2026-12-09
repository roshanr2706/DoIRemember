export default defineContentScript({
  matches: ['https://docs.google.com/document/*'],
  main() {
    // Overlay, doc text fetching and grading are wired up in M2/M3 (see plan.md).
  },
});
