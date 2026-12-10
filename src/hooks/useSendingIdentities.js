import { useCallback, useEffect, useState } from 'react'
import { useWorkspace } from './WorkspaceContext'
import { readData } from '../services/workspace'
import { connectionsPath, knownSenderIds, readSender } from '../services/mail'

/**
 * The current user's "From" choices: a connected account plus a verified sender
 * address on its current login. Senders are known only on the device that added them.
 */
export function useSendingIdentities() {
  const workspace = useWorkspace()
  const organizationId = workspace.organization.id
  const [version, setVersion] = useState(0)
  const [state, setState] = useState({ loading: true, error: null, items: [], accounts: 0 })
  const reload = useCallback(() => {
    setState((current) => ({ ...current, loading: true }))
    setVersion((value) => value + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    async function load() {
      const list = await readData(connectionsPath(workspace.base), { signal })
      const connections = (list.items || []).filter((connection) => connection.state === 'connected')
      const found = await Promise.all(connections.flatMap((connection) =>
        knownSenderIds(organizationId, connection.id).map((senderId) =>
          readSender(workspace.base, connection.id, senderId, { signal })
            .then((sender) => ({ connection, sender }))
            .catch(() => null))))
      const items = found.filter((item) => item
        && item.sender.proofState === 'verified'
        && item.sender.connectionEpoch === item.connection.epoch)
      return { loading: false, error: null, items, accounts: (list.items || []).length }
    }
    load()
      .then((result) => { if (!signal.aborted) setState(result) })
      .catch((error) => { if (!signal.aborted) setState({ loading: false, error, items: [], accounts: 0 }) })
    return () => controller.abort()
  }, [workspace.base, organizationId, version])

  return { ...state, reload }
}

export const identityKey = ({ connection, sender }) => `${connection.id}:${sender.id}`
export const identityLabel = ({ connection, sender }) =>
  `${sender.displayName} <${sender.address}> · ${connection.provider === 'graph' ? 'Outlook' : 'SMTP'}`
