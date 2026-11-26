// Shown wherever the app says an email is on its way. Filtering is silent, so
// the code or ticket is useless to anyone who never thinks to look further than
// the inbox.
export function EmailSpamHint() {
  return (
    <p className="hint">
      Not seeing our email? Check your spam or junk folder, then mark the message
      as not spam so the next one reaches your inbox.
    </p>
  );
}
