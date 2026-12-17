import { freezeSource } from './adapter.js'

// The status travels with the error so the page can tell an expired code (401) from a transient failure.
const refused = (message, status) => Object.assign(new Error(message), { status })

// All requests carry the access code only in the Authorization header.
async function get(path, secret) {
  const response = await fetch(path, {
    headers: { Authorization: 'Bearer ' + secret }, cache: 'no-store', redirect: 'error'
  })
  if (!response.ok) throw refused('Request refused', response.status)
  return freezeSource(await response.json())
}

export const loadIndex = secret => get('/api/weeks', secret)

export const loadWeek = (secret, code) => get('/api/weeks/' + encodeURIComponent(code), secret)
export const loadResources = secret => get('/api/resources', secret)

export async function submitChange(secret, command) {
  const response = await fetch(command.action === 'save' ? '/api/save' : '/api/edit', {
    method: 'POST', body: JSON.stringify(command), redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }
  })
  if (!response.ok) throw refused('Change refused', response.status)
  return freezeSource(await response.json())
}
