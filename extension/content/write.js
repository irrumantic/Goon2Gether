/* The box for writing over the video. A page of the extension in a frame, not part of the site's page: what is typed here
   reaches neither the site nor its keyboard shortcuts. */
const text = document.getElementById('text');
const room = (msg) => chrome.runtime.sendMessage({ to: 'room', ...msg }).catch(() => {});
const close = () => room({ t: 'written' });
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (text.value.trim()) await room({ t: 'say', text: text.value });
  close();
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });        // in fullscreen, the browser takes this key for itself
// Clicked somewhere else before writing anything. While the box opens, the focus also goes away for a moment and comes back
addEventListener('blur', () => setTimeout(() => { if (!text.value && !document.hasFocus()) close(); }, 300));
addEventListener('focus', () => text.focus());                                   // whenever the frame gets the focus, the field has it
text.focus();
