// Where is the mistake in an XML text? MuJoCo only says that it cannot read it.
import { XmlError, parseXml } from '../engine/xml.js';

const SAY = {
  'mismatched tag': 'a tag is closed that was not opened last',
  'no element found': 'the text ends before every tag is closed',
  'not well-formed (invalid token)': 'there is a character that does not belong there',
  'unclosed token': 'a tag begins there and does not end',
  'unclosed comment': 'a comment begins there and does not end',
  'syntax error': 'there is text outside of all tags',
};
/** One sentence with the line of the first mistake, or '' if the XML is fine. */
export function xmlMistake(text) {
  try {
    parseXml(text);
    return '';
  } catch (e) {
    if (!(e instanceof XmlError)) return '';
    const [, what, line] = /^(.*?): line (\d+)/.exec(e.message) || [, e.message, ''];
    return `${line ? `in line ${line}, ` : ''}${SAY[what] || what}`;
  }
}
