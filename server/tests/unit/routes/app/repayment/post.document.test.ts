import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { Hono } from 'hono'

import { emptyRepaymentCaseFile } from '../../../../../../shared/repayment-case-file'
import { exportRepaymentDocument } from '../../../../../routes/repayment'
import type { AuthEnv } from '../../../../../utils/authenticate-user'
import { authorizeModule } from '../../../../../utils/authorize-role'
import { writeSetup } from '../../../../../utils/setup-store'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'
import { filledChronology, filledRepaymentCaseFile } from '../../../../repayment-document-fixture'

withTestDatastore('repayment_document_export', { scope: 'each' })
const dossier = emptyRepaymentCaseFile()
const filled = filledRepaymentCaseFile()

const app = new Hono<AuthEnv>()
app.use('*', async (context, next) => {
  const email = context.req.header('x-user')
  if (email) {
    context.set('user', {
      email,
      isAdministrator: false,
      moduleIds: email === 'nope@example.org' ? [] : ['repayment'],
      profileId: null
    })
  }
  await next()
})
app.post('/repayment/documents', authorizeModule('repayment'), exportRepaymentDocument)

function request(body: unknown, email = 'ada@example.org') {
  return app.request('/repayment/documents', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user': email },
    body: JSON.stringify(body)
  })
}

describe('POST /repayment/documents', () => {
  it('refuse un dossier illisible ou un module absent', async () => {
    expect((await request({})).status).toBe(400)
    expect(
      (await request({ document: 'plan', format: 'docx', dossier }, 'nope@example.org')).status
    ).toBe(403)
  })

  it('rend le plan déposé', async () => {
    expect((await request({ document: 'plan', format: 'docx', dossier })).status).toBe(400)
    const bytes = new Uint8Array(
      readFileSync(
        join(
          import.meta.dir,
          "../../../../../../docs/public/core-intelligence-hlm/templates/Impayés - docx - Plan d'apurement.docx"
        )
      )
    )
    await writeSetup('repayment/plan.docx', bytes)
    const response = await request({
      document: 'plan',
      format: 'docx',
      dossier: filled,
      chronologie: filledChronology
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('wordprocessingml')
    expect(decodeURIComponent(response.headers.get('content-disposition') ?? '')).toContain(
      'Plan d’apurement.docx'
    )
    const body = new Uint8Array(await response.arrayBuffer())
    expect(body[0]).toBe(0x50)
    expect(body[1]).toBe(0x4b)
  })
})
