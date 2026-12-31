const SPECIAL_CHARACTERS: Record<string, string> = {
  c: '⌀',
  d: '°',
  p: '±',
}

/** Letters that the GDT fonts of the CAD (AIGDT, AMGDT, GDT) draw as symbols. */
const GDT_SYMBOLS: Record<string, string> = {
  a: '∠',
  b: '⟂',
  c: '⏥',
  d: '⌓',
  e: '○',
  f: '∥',
  g: '⌭',
  h: '↗',
  i: '⌯',
  j: '⌖',
  k: '⌒',
  l: 'Ⓛ',
  m: 'Ⓜ',
  n: '⌀',
  o: '□',
  p: 'Ⓟ',
  q: '℄',
  r: '◎',
  s: 'Ⓢ',
  t: '⌰',
  u: '⏤',
  v: '⌴',
  w: '⌵',
  x: '↧',
  y: '⌲',
  z: '⌳',
}

/** Argument of `\\f` or `\\F`: the font name comes before the first `|` or the extension. */
const isGdtFont = (argument: string): boolean =>
  /^(ai|am)?gdt(\.\w+)?(\||$)/i.test(argument.trim())

/** Replaces the `%%` codes shared by TEXT and MTEXT (`%%c`, `%%d`, `%%p`...). */
const replacePercentCodes = (text: string): string =>
  text
    .replace(/%%([cdp])/gi, (_, code: string) => {
      return SPECIAL_CHARACTERS[code.toLowerCase()]
    })
    .replace(/%%(\d{3})/g, (_, code: string) => {
      return String.fromCodePoint(Number(code))
    })
    // Underline, overline and strikethrough toggles.
    .replace(/%%[uok]/gi, '')

const replaceUnicodeCodes = (text: string): string =>
  text.replace(/\\U\+([0-9a-f]{4})/gi, (_, code: string) => {
    return String.fromCodePoint(Number.parseInt(code, 16))
  })

/**
 * Content of a TEXT entity as shown by the CAD.
 *
 * @param text - Raw string of the entity
 */
export function textToPlainText(text: string): string {
  return replacePercentCodes(replaceUnicodeCodes(text))
}

/** `\S1/2;` or `\S+0.1^-0.2;`: kept apart from the number before it. */
const flattenStack = (content: string, previous: string): string => {
  const [upper, lower = ''] = content
    .split(/[\^/#]/, 2)
    .map((part) => part.trim())
  const stack = upper && lower ? `${upper}/${lower}` : upper || lower
  return /[^\s(]$/.test(previous) && stack ? ` ${stack}` : stack
}

/**
 * Lines of an MTEXT content without its formatting codes.
 *
 * Fonts, heights, colors and alignment are dropped. Stacked texts (fractions and
 * tolerances) become `upper/lower`, separated from the text before them, so a
 * tolerance never reads as more digits of the value. Letters in a GDT font become
 * the symbol that the CAD draws, such as `n` for the diameter.
 *
 * @param text - Raw string of the entity
 */
export function mtextToPlainLines(text: string): string[] {
  const source = replaceUnicodeCodes(text)
  let plain = ''
  let i = 0
  let gdtFont = false
  // A font set inside a group ends with the group.
  const outerFonts: boolean[] = []
  while (i < source.length) {
    const char = source[i]
    if (char === '{' || char === '}') {
      if (char === '{') outerFonts.push(gdtFont)
      else gdtFont = outerFonts.pop() ?? gdtFont
      i += 1
      continue
    }
    if (char !== '\\' || i === source.length - 1) {
      plain += (gdtFont && GDT_SYMBOLS[char.toLowerCase()]) || char
      i += 1
      continue
    }

    const code = source[i + 1]
    i += 2
    if ('\\{}'.includes(code)) {
      plain += code
    } else if (code === '~') {
      plain += ' '
    } else if ('PXN'.includes(code)) {
      plain += '\n'
    } else if ('LlOoKk'.includes(code)) {
      // Underline, overline and strikethrough toggles have no argument.
    } else if ('SACcFfHQTWp'.includes(code)) {
      const end = source.indexOf(';', i)
      const argument = source.slice(i, end === -1 ? undefined : end)
      if (code === 'S') plain += flattenStack(argument, plain)
      if (code === 'f' || code === 'F') gdtFont = isGdtFont(argument)
      i = end === -1 ? source.length : end + 1
    } else {
      plain += `\\${code}`
    }
  }
  return replacePercentCodes(plain).split('\n')
}
