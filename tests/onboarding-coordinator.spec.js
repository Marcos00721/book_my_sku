import { expect, test } from '@playwright/test'
import { createOnboardingCoordinator } from '../src/services/onboardingCoordinator'

const fields = { industry:'Education',address:{line1:'1 School Road',city:'Jaipur',country:'IN',stateCode:'IN-RJ',postalCode:'302001'} }
const base = { actorId:'actor-a',currentActorId:() => 'actor-a',withLock:async (_key,task) => task(),refreshPermissions:async () => {} }
const subscription = { flowVersion:4,status:'preparing' }

test('Finish is one request with the last edits and their revision, and brings the next step back', async () => {
  let setup = { revision:3,complete:false,locked:false,industry:'',address:{} }
  const calls = []
  const coordinator = createOnboardingCoordinator({
    ...base,
    request:async (method,path,body) => {
      calls.push({ method,path,body })
      if (method === 'GET' && path === '/onboarding/setup') return structuredClone(setup)
      if (path === '/onboarding/setup/finish') {
        const { expectedRevision,...draft } = body
        setup = { ...setup,...draft,revision:expectedRevision + 1,complete:true }
        return { setup,journey:{ actorId:'actor-a',setup,billing:subscription,nextAction:'wait_provisioning' } }
      }
      throw new Error(`Unexpected request: ${method} ${path}`)
    },
  })
  await coordinator.load()
  coordinator.edit(fields)
  // Two quick clicks share one request.
  const [first,second] = await Promise.all([coordinator.finish(),coordinator.finish()])
  expect(first.nextAction).toBe('wait_provisioning')
  expect(second).toBe(first)
  expect(calls.map(call => `${call.method} ${call.path}`)).toEqual(['GET /onboarding/setup','POST /onboarding/setup/finish'])
  expect(calls[1].body).toEqual({ ...fields,expectedRevision:3 })
  // Complete details cannot be changed again.
  expect(() => coordinator.edit({industry:'Manufacturing'})).toThrow('SETUP_COMPLETED')
})

for (const status of [503,408,429,0]) {
  test(`a Finish answered with ${status || 'no answer'} is sent again unchanged, and nothing else is written meanwhile`, async () => {
    let setup = { revision:3,complete:false,locked:false,industry:'',address:{} }
    const finishes = []
    const coordinator = createOnboardingCoordinator({
      ...base,
      request:async (method,path,body) => {
        if (method === 'GET' && path === '/onboarding/setup') return structuredClone(setup)
        if (path === '/onboarding/setup/finish') {
          finishes.push(body)
          // The first save happened, but its answer never arrived.
          if (finishes.length === 1) {
            setup = { ...setup,...fields,revision:4,complete:true }
            throw Object.assign(new Error('Response lost'),{ status,retryAfterMs:status === 429 ? 2000 : 0 })
          }
          return { setup,journey:{ actorId:'actor-a',setup,billing:subscription,nextAction:'wait_provisioning' } }
        }
        throw new Error(`Unexpected request: ${method} ${path}`)
      },
    })
    await coordinator.load()
    coordinator.edit(fields)
    const failure = await coordinator.finish().catch(error => error)
    expect(failure.code).toBe('FINISH_STATUS_REQUIRED')
    expect(failure.retryAfterMs).toBe(status === 429 ? 2000 : 0)
    expect(() => coordinator.edit({industry:'Changed my mind'})).toThrow('saved')
    await expect(coordinator.save()).rejects.toMatchObject({ code:'FINISH_STATUS_REQUIRED' })
    await expect(coordinator.load()).rejects.toMatchObject({ code:'FINISH_STATUS_REQUIRED' })
    const result = await coordinator.finish()
    expect(result.nextAction).toBe('wait_provisioning')
    expect(finishes).toHaveLength(2)
    expect(finishes[1]).toEqual(finishes[0])
    expect(finishes[0]).toEqual({ ...fields,expectedRevision:3 })
  })
}

test('a refused Finish keeps the draft open, and details the server finds incomplete stay editable', async () => {
  let setup = { revision:0,complete:false,locked:false,industry:'',address:{} }
  let refuse = true
  const finishes = []
  const coordinator = createOnboardingCoordinator({
    ...base,
    request:async (method,path,body) => {
      if (method === 'GET') return structuredClone(setup)
      finishes.push(body)
      if (refuse) throw Object.assign(new Error('Review the newer company details.'),{ status:409,code:'SETUP_CHANGED' })
      const { expectedRevision,...draft } = body
      setup = { ...setup,...draft,revision:expectedRevision + 1,blockers:[{ field:'address.city',message:'This field is required.' }] }
      return { setup,journey:{ actorId:'actor-a',setup,nextAction:'complete_company' } }
    },
  })
  await coordinator.load()
  coordinator.edit({ industry:'Education' })
  await expect(coordinator.finish()).rejects.toMatchObject({ status:409,code:'SETUP_CHANGED' })
  expect(coordinator.pending()).toEqual({ industry:'Education' })
  refuse = false
  const result = await coordinator.finish()
  expect(result.setup.complete).toBe(false)
  expect(result.setup.blockers).toHaveLength(1)
  // Saved as a draft: the next edit starts from the new revision.
  coordinator.edit({ address:{ city:'Jaipur' } })
  await coordinator.finish()
  expect(finishes.at(-1)).toEqual({ address:{ city:'Jaipur' },expectedRevision:1 })
})

test('a server without the one-request Finish gets the older save, complete and read steps', async () => {
  let setup = { revision:0,complete:false,locked:false,industry:'',address:{} }
  const calls = []
  const coordinator = createOnboardingCoordinator({
    ...base,
    request:async (method,path,body) => {
      calls.push(`${method} ${path}`)
      if (method === 'GET' && path === '/onboarding/setup') return structuredClone(setup)
      if (method === 'GET' && path === '/onboarding/journey') return { actorId:'actor-a',setup,billing:subscription,nextAction:'wait_provisioning' }
      if (path === '/onboarding/setup/finish') throw Object.assign(new Error('Route not found'),{ status:404,code:'NOT_FOUND' })
      if (method === 'PATCH') { expect(body.expectedRevision).toBe(0); setup = { ...setup,...body,revision:1 }; delete setup.expectedRevision; return setup }
      if (path === '/onboarding/setup/complete') { expect(body).toEqual({expectedRevision:1}); setup = { ...setup,revision:2,complete:true }; return setup }
      throw new Error(`Unexpected request: ${method} ${path}`)
    },
  })
  await coordinator.load()
  coordinator.edit(fields)
  const result = await coordinator.finish()
  expect(result.nextAction).toBe('wait_provisioning')
  expect(calls).toEqual([
    'GET /onboarding/setup','POST /onboarding/setup/finish','PATCH /onboarding/setup','POST /onboarding/setup/complete','GET /onboarding/journey',
  ])
})

test('complete details cannot be edited, and an account change stops every write', async () => {
  let actor = 'actor-a'
  const writes = []
  const coordinator = createOnboardingCoordinator({
    ...base,currentActorId:() => actor,
    request:async (method,_path,body) => { if (method === 'GET') return { revision:4,complete:true,locked:false,industry:'Education' }; writes.push(body); return {} },
  })
  await coordinator.load()
  expect(() => coordinator.edit({industry:'Manufacturing'})).toThrow('SETUP_COMPLETED')
  actor = 'actor-b'
  expect(() => coordinator.edit({industry:'Another draft'})).toThrow('ACCOUNT_CHANGED')
  await expect(coordinator.finish()).rejects.toMatchObject({ code:'ACCOUNT_CHANGED' })
  expect(writes).toEqual([])
})
