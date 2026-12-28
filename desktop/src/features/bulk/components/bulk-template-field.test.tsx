import { describe, expect, test } from 'bun:test'

import { BulkTemplateField } from './bulk-template-field'

describe('BulkTemplateField', () => {
  test('rend le champ contrôlé avec la valeur de modèle', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <BulkTemplateField
          id="message"
          value="Bonjour {{nom_locataire}}"
          fields={[{ value: 'nom_locataire', label: 'nom_locataire' }]}
          fieldsLoading={false}
          fieldsError={null}
          onChange={() => {}}
        />
      )
    })

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea#message')
    expect(textarea?.value).toBe('Bonjour {{nom_locataire}}')

    await act(async () => root.unmount())
    container.remove()
  })
})
