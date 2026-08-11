import * as cheerio from 'cheerio'
import mammoth from 'mammoth'
import type { ParsedBlock, ParsedDocument, ParsedSection } from '../rag/types'

const STYLE_MAP = [
  "p[style-name='heading 1'] => h1:fresh",
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='标题 1'] => h1:fresh",
  "p[style-name='标题1'] => h1:fresh",
  "p[style-name='标题2'] => h2:fresh",
  "p[style-name='标题 2'] => h2:fresh",
  "p[style-name='heading 2'] => h2:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='heading 3'] => h3:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='heading 4'] => h4:fresh",
  "p[style-name='Heading 4'] => h4:fresh",
  "p[style-name='heading 5'] => h5:fresh",
  "p[style-name='Heading 5'] => h5:fresh",
  "p[style-name='heading 6'] => h6:fresh",
  "p[style-name='Heading 6'] => h6:fresh",
]

type CheerioInput = Parameters<cheerio.CheerioAPI>[0]

export async function parseOmicsOneDocx(docxPath: string): Promise<ParsedDocument> {
  let imageCounter = 0
  const result = await mammoth.convertToHtml(
    { path: docxPath },
    {
      includeDefaultStyleMap: true,
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async () => {
        imageCounter += 1
        return { src: `#omicsone-image-${imageCounter}`, alt: `图片/截图 ${imageCounter}` }
      }),
    },
  )

  const $ = cheerio.load(result.value)
  const warnings = result.messages.map((message) => `${message.type}: ${message.message}`)
  const sections: ParsedSection[] = []
  const blocks: ParsedBlock[] = []
  const headingStack: ParsedSection[] = []

  let sectionOrdinal = 0
  let blockOrdinal = 0

  function currentSection() {
    if (headingStack.length > 0) {
      return headingStack[headingStack.length - 1]
    }

    let root = sections.find((section) => section.key === 'section-0')
    if (!root) {
      root = {
        key: 'section-0',
        parentKey: null,
        level: 0,
        heading: '文档封面',
        sectionPath: '文档封面',
        ordinal: sectionOrdinal++,
      }
      sections.push(root)
    }
    return root
  }

  function pushSection(level: number, heading: string) {
    while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
      headingStack.pop()
    }

    const parent = headingStack.at(-1) ?? null
    const section: ParsedSection = {
      key: `section-${sectionOrdinal}`,
      parentKey: parent?.key ?? null,
      level,
      heading,
      sectionPath: [...headingStack.map((item) => item.heading), heading].join(' > '),
      ordinal: sectionOrdinal++,
    }

    sections.push(section)
    headingStack.push(section)
  }

  function pushBlock(kind: ParsedBlock['kind'], rawText: string) {
    const text = normalizeText(rawText)
    if (!text) return

    const section = currentSection()
    blocks.push({
      kind,
      text,
      sectionKey: section.key,
      sectionPath: section.sectionPath,
      heading: section.heading,
      ordinal: blockOrdinal++,
    })
  }

  function handleElement(element: CheerioInput) {
    const tagName = String($(element).prop('tagName') ?? '').toLowerCase()
    const text = normalizeText($(element).text())

    if (!tagName) return

    if (/^h[1-6]$/.test(tagName)) {
      if (text) pushSection(Number(tagName.slice(1)), text)
      return
    }

    const heuristicHeadingLevel = inferHeadingLevel(text)
    if (heuristicHeadingLevel) {
      pushSection(heuristicHeadingLevel, text)
      return
    }

    if (tagName === 'p') {
      if (text) {
        pushBlock('paragraph', text)
        return
      }

      const imageCount = $(element).find('img').length
      for (let index = 0; index < imageCount; index += 1) {
        pushBlock('image', `[图片/截图 ${blocks.length + 1}]`)
      }
      return
    }

    if (tagName === 'ul' || tagName === 'ol') {
      $(element)
        .children('li')
        .each((_, item) => pushBlock('paragraph', $(item).text()))
      return
    }

    if (tagName === 'table') {
      pushBlock('table', tableToMarkdown($, element))
      return
    }

    if (tagName === 'img') {
      pushBlock('image', `[图片/截图 ${blocks.length + 1}]`)
    }
  }

  $('body')
    .children()
    .each((_, element) => handleElement(element))

  return { sections, blocks, warnings }
}

function normalizeText(value: string) {
  return value.replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
}

function inferHeadingLevel(text: string) {
  if (!text || text.length > 80) return null

  const numbered = text.match(/^(\d{1,2}(?:\.\d{1,2})*)[.．、]/)
  if (!numbered) return null

  const depth = numbered[1].split('.').length
  return Math.min(depth + 1, 6)
}

function tableToMarkdown($: cheerio.CheerioAPI, table: CheerioInput) {
  const rows: string[][] = []

  $(table)
    .find('tr')
    .each((_, row) => {
      const cells: string[] = []
      $(row)
        .find('th,td')
        .each((__, cell) => {
          cells.push(normalizeText($(cell).text()))
        })
      if (cells.some(Boolean)) rows.push(cells)
    })

  if (rows.length === 0) return ''

  const width = Math.max(...rows.map((row) => row.length))
  const normalizedRows = rows.map((row) => [...row, ...Array.from({ length: width - row.length }, () => '')])
  const header = normalizedRows[0]
  const separator = Array.from({ length: width }, () => '---')
  const body = normalizedRows.slice(1)

  return [header, separator, ...body].map((row) => `| ${row.join(' | ')} |`).join('\n')
}
