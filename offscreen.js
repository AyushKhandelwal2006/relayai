chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  if (message.action !== 'OFFSCREEN_COPY') return;
  // navigator.clipboard needs a focused page, which an offscreen document never is.
  var textarea = document.getElementById('text');
  textarea.value = message.text;
  textarea.select();
  sendResponse(document.execCommand('copy'));
});
