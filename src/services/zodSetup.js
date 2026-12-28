import { config } from 'zod'

// zod can build its checks as generated code, and first tests whether the page
// allows that. Where the server forbids code built from text (the Cloud Run
// address), that test is refused and reported as a blocked script. Say so up
// front: zod then never tries, and checks every form the plain way.
// Import this before anything that reads a form.
config({ jitless: true })
