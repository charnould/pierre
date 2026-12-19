if (!Bun.env['AUTH_SECRET'] || Bun.env['AUTH_SECRET'].length < 32) {
  Bun.env['AUTH_SECRET'] = 's'.repeat(32)
}
if (!Bun.env['OTTO_TOKEN']) Bun.env['OTTO_TOKEN'] = 'test-otto-token'
