import { describe, expect, it } from 'bun:test'

import {
  buildWikipediaUrl,
  parseWikipediaResponse,
  renderWikipediaMarkdown
} from '../../../scripts/wikipedia'

// ─── renderWikipediaMarkdown ──────────────────────────────────────────────────

describe('renderWikipediaMarkdown', () => {
  it('prepends the page title as an ATX H1 and converts body paragraphs', () => {
    const md = renderWikipediaMarkdown(
      '<div class="mw-parser-output"><p>Un paragraphe.</p></div>',
      'Mon titre'
    )
    expect(md).toBe('# Mon titre\n\nUn paragraphe.')
  })

  describe('noise removal', () => {
    it('removes .infobox, .reflist, .navbox, .hatnote, and figure elements', () => {
      const html = `<div class="mw-parser-output">
        <div class="hatnote">Voir aussi</div>
        <table class="infobox"><tr><td>Données</td></tr></table>
        <figure><img src="x.png"/><figcaption>Légende</figcaption></figure>
        <p>Texte utile.</p>
        <div class="reflist">Références</div>
        <div class="navbox">Navigation</div>
      </div>`
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).toContain('Texte utile.')
      for (const noise of ['Voir aussi', 'Données', 'Légende', 'Références', 'Navigation']) {
        expect(md).not.toContain(noise)
      }
    })

    it('removes footnote markers without touching the surrounding sentence', () => {
      const html = `<div class="mw-parser-output"><p>Phrase.<sup class="reference"><a href="#cite_note-1">[1]</a></sup> <sup class="need_ref_tag"><a href="/wiki/Aide:Référence_nécessaire">[réf. nécessaire]</a></sup> Suite.</p></div>`
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).not.toContain('[1]')
      expect(md).not.toContain('réf. nécessaire')
      expect(md).toContain('Phrase.')
      expect(md).toContain('Suite.')
    })

    it('strips <img> tags and unwraps <a> tags keeping their text', () => {
      const html =
        '<div class="mw-parser-output"><p>Voir <a href="https://example.com">cet article</a>.</p><img src="photo.jpg" alt="Photo"/></div>'
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).toContain('Voir cet article.')
      expect(md).not.toContain('https://example.com')
      expect(md).not.toContain('photo.jpg')
      expect(md).not.toContain('Photo')
    })

    it('replaces non-breaking spaces and removes zero-width / directional marks', () => {
      const html =
        '<div class="mw-parser-output"><p>Valeur\u00A0: 42\u00A0% Texte\u200Bpropre\u200D.</p></div>'
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).not.toContain('\u00A0')
      expect(md).not.toMatch(/\u200B|\u200C|\u200D|\u200E|\u200F|\uFEFF/)
      expect(md).toContain('Valeur : 42 % Textepropre.')
    })
  })

  describe('div/span unwrapping and boilerplate section removal', () => {
    it('unwraps nested <div> and <span> wrappers while preserving content', () => {
      const html =
        '<div class="mw-parser-output"><div><div><p>Texte avec <span><span>span imbriqué</span></span>.</p></div></div></div>'
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).toContain('Texte avec span imbriqué.')
    })

    it('removes boilerplate sections and stops at the next heading of equal or higher level', () => {
      const html = `<div class="mw-parser-output">
        <p>Corps principal.</p>
        <h2>Notes et références</h2>
        <p>À supprimer.</p>
        <h2>Autre section</h2>
        <p>À conserver.</p>
        <h2>Liens externes</h2>
        <ul><li>http://example.com</li></ul>
        <h2>Annexes</h2>
        <p>Contenu des annexes.</p>
      </div>`
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).toContain('Corps principal.')
      expect(md).toContain('## Autre section')
      expect(md).toContain('À conserver.')
      expect(md).not.toContain('À supprimer.')
      expect(md).not.toContain('http://example.com')
      expect(md).not.toContain('Contenu des annexes.')
    })
  })

  describe('table conversion to GFM', () => {
    it('converts a simple HTML table and escapes pipe characters inside cells', () => {
      const html = `<div class="mw-parser-output">
        <table>
          <tr><th>Nom</th><th>Valeur</th></tr>
          <tr><td>Alpha</td><td>A | B</td></tr>
          <tr><td>Beta</td><td>2</td></tr>
        </table>
      </div>`
      const md = renderWikipediaMarkdown(html, 'Page')
      expect(md).toContain('| Nom | Valeur |')
      expect(md).toContain('| --- | --- |')
      expect(md).toContain('| Alpha | A \\| B |')
      expect(md).toContain('| Beta | 2 |')
    })

    it('drops empty tables and empty rows', () => {
      expect(
        renderWikipediaMarkdown('<div class="mw-parser-output"><table></table></div>', 'Page')
      ).toBe('# Page')
      expect(
        renderWikipediaMarkdown(
          '<div class="mw-parser-output"><table><tr></tr></table></div>',
          'Page'
        )
      ).toBe('# Page')
    })

    it('repeats a rowspan down the rows, leaves extra colspan cells empty, and cleans caption', () => {
      const html = `<div class="mw-parser-output">
        <table>
          <caption>Plafond <sup class="reference"><a href="#cite_note-7">[7]</a></sup></caption>
          <tr>
            <td rowspan="2">Arthur Levasseur</td>
            <td>Logement</td>
            <td rowspan="2" colspan="2">Plein exercice</td>
            <td>Painlevé II</td>
            <td>17 avril 1925</td>
            <td>29 octobre 1925</td>
          </tr>
          <tr>
            <td>Habitation</td>
            <td>Painlevé III</td>
            <td>29 octobre 1925</td>
            <td>19 juillet 1926</td>
          </tr>
        </table>
      </div>`
      const md = renderWikipediaMarkdown(html, 'Page')
      const rows = md.split('\n').filter((line) => line.startsWith('|'))
      const widths = new Set(
        rows.map((line) => {
          let pipes = 0
          for (let i = 0; i < line.length; i++) if (line.charCodeAt(i) === 124) pipes++
          return pipes + 1
        })
      )

      expect(md).toContain('Plafond')
      expect(md).not.toContain('[7]')
      expect(widths.size).toBe(1)
      expect(md.match(/Arthur Levasseur/g)).toHaveLength(2)
      expect(md).toContain(
        '| Arthur Levasseur | Logement | Plein exercice |  | Painlevé II | 17 avril 1925 | 29 octobre 1925 |'
      )
      expect(md).toContain(
        '| Arthur Levasseur | Habitation | Plein exercice |  | Painlevé III | 29 octobre 1925 | 19 juillet 1926 |'
      )
    })
  })
})

// ─── Wikipedia API helpers ────────────────────────────────────────────────────

describe('Wikipedia API helpers', () => {
  it('builds a properly encoded MediaWiki parse URL', () => {
    const url = new URL(buildWikipediaUrl("Agence_nationale_de_l'habitat"))
    expect(url.origin + url.pathname).toBe('https://fr.wikipedia.org/w/api.php')
    expect(url.searchParams.get('action')).toBe('parse')
    expect(url.searchParams.get('redirects')).toBe('true')
    expect(url.searchParams.get('page')).toBe("Agence_nationale_de_l'habitat")
  })

  it('rejects MediaWiki HTTP-200 error payloads, missing fields, and unsafe titles', () => {
    expect(() =>
      parseWikipediaResponse(
        { error: { code: 'missingtitle', info: 'Page does not exist' } },
        'Page'
      )
    ).toThrow(/missingtitle/)
    expect(() => parseWikipediaResponse({ parse: { title: 'Only title' } }, 'Page')).toThrow(
      /missing parse\.title or parse\.text/
    )
    expect(() =>
      parseWikipediaResponse({ parse: { title: '../escape', text: '<p>x</p>' } }, 'Page')
    ).toThrow(/unsafe output title/)
    expect(() =>
      parseWikipediaResponse({ parse: { title: 'bad\0title', text: '<p>x</p>' } }, 'Page')
    ).toThrow(/unsafe output title/)
    expect(
      parseWikipediaResponse({ parse: { title: 'Logement social', text: '<p>OK</p>' } }, 'Page')
    ).toEqual({ title: 'Logement social', html: '<p>OK</p>' })
  })
})
