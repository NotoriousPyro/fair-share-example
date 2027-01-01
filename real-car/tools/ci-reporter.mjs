/* Says on GitHub, as annotations of the run, which tests failed and why:
 * these can be read without opening the log. */
const line = text => String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export default async function* report(events) {
  for await (const { type, data } of events) {
    if (type === 'test:diagnostic' && data.message.startsWith('waited: ')) yield '::notice::' + line(data.message) + '\n';
    if (type !== 'test:fail') continue;
    const error = data.details.error, cause = error.cause || error;
    yield '::error::' + line(data.name + ' (' + Math.round(data.details.duration_ms / 1000) + ' s): ' +
      String(cause.stack || cause.message || cause).slice(0, 1500)) + '\n';
  }
}
