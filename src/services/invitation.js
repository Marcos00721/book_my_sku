import { ApiError, headerlessApi } from './api'
import { mutate } from './workspace'

let pending
let preparing

export function captureInvitation() {
  if (window.location.hash) {
    const values = new URLSearchParams(window.location.hash.slice(1))
    const organizationId = values.get('organizationId')
    const invitationId = values.get('invitationId')
    const token = values.get('token')
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname,
    )
    pending =
      /^[a-f\d]{24}$/i.test(organizationId || '') &&
      /^[a-f\d]{24}$/i.test(invitationId || '') &&
      token
        ? { organizationId, invitationId, token }
        : null
  }
  return pending
}
export function hasPendingInvitation() {
  return Boolean(pending)
}
export function clearInvitation() {
  pending = null
  preparing = null
}

const invitationPath = ({ organizationId, invitationId }) =>
  `/organizations/${organizationId}/invitations/${invitationId}`

function readAccount(response) {
  const account = response?.data
  const signIn = account?.flow === 'sign_in'
  const setPassword =
    account?.flow === 'set_password' &&
    typeof account.authUserId === 'string' &&
    ['invite', 'email'].includes(account.authType) &&
    typeof account.authTokenHash === 'string'
  if ((!signIn && !setPassword) || typeof account.email !== 'string')
    throw new ApiError('The server returned an unexpected response.', {
      status: 502,
      code: 'INVALID_RESPONSE',
    })
  return account
}

// Ask the server which screen this invitation needs: "sign_in" for a person who
// already has an account, "set_password" (with a one-use proof) for a new one.
// No sign-in is needed. Each call replaces the proof from the call before it, so
// the answer is shared (React StrictMode runs effects twice) until `fresh` asks
// for a new one.
export function prepareInvitationAccount(invitation, { fresh = false } = {}) {
  if (fresh || preparing?.token !== invitation.token)
    preparing = {
      token: invitation.token,
      promise: headerlessApi
        .post(`${invitationPath(invitation)}/account`, {
          token: invitation.token,
        })
        .then(readAccount),
    }
  return preparing.promise
}

// Join the team as the signed-in person. A repeat of the same request cannot
// add a second member or use a second seat.
export function acceptInvitation(invitation) {
  return mutate('post', `${invitationPath(invitation)}/accept`, {
    token: invitation.token,
  })
}
