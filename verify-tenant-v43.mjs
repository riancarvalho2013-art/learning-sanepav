
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const directory = await mkdtemp(join(tmpdir(), 'learning-v43-tenant-'))

process.env.NODE_ENV = 'test'
process.env.LEARNING_DB = join(directory, 'security.sqlite')
process.env.LEARNING_MEDIA_MODE = 'sqlite'
process.env.LEARNING_BACKUP_DIRECTORY = ''
process.env.LEARNING_NOTIFICATIONS_ENABLED = 'false'

const origin = 'https://learning-v43.example.test'
const identity = 'v43-security-test'
const password = randomUUID() + randomUUID()
const violations = []

try {
  const { BUCKET, DOMAIN } = await import('./storage.mjs')
  const { default: app } = await import('./platform.mjs')
  const { handleKirkpatrickV7 } = await import('./kirkpatrick-v7.mjs')

  async function call(path, cookie = '', body) {
    const req = new Request(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin,
        cookie,
        'content-type': 'application/json',
        'oai-authenticated-user-id': identity
      },
      ...(body === undefined ? {} : {
        body: JSON.stringify(body)
      })
    })

    const context = { BUCKET, DOMAIN }

    const response = path.startsWith('kirkpatrick/v7/')
      ? await handleKirkpatrickV7(req, context)
      : await app.fetch(req, context)

    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0]
    }
  }

  async function good(path, cookie, body) {
    const result = await call(path, cookie, body)
    assert.equal(result.status, 200, path + ': ' + JSON.stringify(result.data))
    return result
  }

  function check(label, condition) {
    if (condition) {
      console.log('PASS:', label)
    } else {
      violations.push(label)
      console.error('FAIL:', label)
    }
  }

  const denied = result => [403, 404].includes(result.status)

  const admin = (await good('login', '', {
    name: 'V43 Admin',
    email: 'admin@example.test',
    password
  })).cookie

  const companyA = (await good('v2/company', admin, {
    name: 'Empresa QA A'
  })).data.id

  const companyB = (await good('v2/company', admin, {
    name: 'Empresa QA B'
  })).data.id

  async function createUser(name, role, companyId) {
    const email = name + '@example.test'

    await good('user', admin, {
      name,
      email,
      role,
      active: true,
      password,
      ...(companyId ? {
        organization: {
          company_id: companyId,
          revision: 0
        }
      } : {})
    })

    const organization = (await good('v2/organization', admin)).data

    const person = organization.people.find(
      item => item.email === email || item.name === name
    )

    assert.ok(person, 'Usuario QA ausente: ' + name)

    const session = await good('login', '', {
      email,
      password
    })

    return {
      id: person.id,
      cookie: session.cookie
    }
  }

  const hrA = await createUser('rh-a', 'RH/DHO', companyA)
  const hrB = await createUser('rh-b', 'RH/DHO', companyB)
  const employeeA = await createUser('employee-a', 'Colaborador', companyA)
  const employeeB = await createUser('employee-b', 'Colaborador', companyB)
  const orphan = await createUser('rh-sem-empresa', 'RH/DHO', null)

  const courseInput = {
    title: 'Curso privado QA A',
    type: 'Leitura',
    track: 'V43 Security',
    body: 'Conteudo exclusivo da empresa A',
    minutes: 10,
    companyId: companyA
  }

  await good('course', hrA.cookie, courseInput)

  const course = (await good('data', hrA.cookie))
    .data.courses.find(item => item.title === courseInput.title)

  assert.ok(course, 'Curso da empresa A ausente')

  await good('courseState', hrA.cookie, {
    id: course.id,
    revision: course.revision,
    status: 'published'
  })

  const published = (await good('data', hrA.cookie))
    .data.courses.find(item => item.id === course.id)

  assert.equal(published.status, 'published')

  await good('mission', hrA.cookie, {
    title: 'Trilha privada QA A',
    description: 'Trilha exclusiva da empresa A',
    companyId: companyA,
    courses: [course.id],
    sequential: false
  })

  const mission = (await good('data', hrA.cookie))
    .data.missions.find(item => item.title === 'Trilha privada QA A')

  assert.ok(mission, 'Trilha da empresa A ausente')

  await good('assign', hrA.cookie, {
    person: employeeA.id,
    course: course.id
  })

  const ownEmployeeData = (await good('data', employeeA.cookie)).data

  assert.ok(
    ownEmployeeData.courses.some(item => item.id === course.id),
    'Colaborador autorizado perdeu acesso'
  )

  console.log('PASS: acesso autorizado na empresa A')

  const otherData = (await good('data', hrB.cookie)).data

  check(
    'RH B nao visualiza curso privado A',
    !otherData.courses.some(item => item.id === course.id)
  )

  check(
    'RH B nao visualiza trilha privada A',
    !otherData.missions.some(item => item.id === mission.id)
  )

  const orphanData = (await good('data', orphan.cookie)).data

  check(
    'RH sem empresa nao visualiza curso privado A',
    !orphanData.courses.some(item => item.id === course.id)
  )

  check(
    'RH sem empresa nao visualiza trilha privada A',
    !orphanData.missions.some(item => item.id === mission.id)
  )

  check(
    'RH B nao acessa contexto da empresa A',
    denied(await call('data?company=' + companyA, hrB.cookie))
  )

  const kpA = await good('kirkpatrick/v7/options', hrA.cookie)

  assert.ok(kpA.data.courses.some(item => item.id === course.id))

  const kpB = await good('kirkpatrick/v7/options', hrB.cookie)

  check(
    'Kirkpatrick B nao lista curso privado A',
    !kpB.data.courses.some(item => item.id === course.id)
  )

  check(
    'Kirkpatrick bloqueia combinacao empresa B e curso A',
    denied(await call(
      'kirkpatrick/v7/summary?company=' + companyB + '&course=' + course.id,
      hrB.cookie
    ))
  )

  check(
    'RH B nao matricula colaborador em curso privado A',
    denied(await call('assign', hrB.cookie, {
      person: employeeB.id,
      course: course.id
    }))
  )

  check(
    'RH B nao atribui trilha privada A',
    denied(await call('missionAssign', hrB.cookie, {
      id: mission.id,
      people: [employeeB.id]
    }))
  )

  check(
    'RH B nao altera curso privado A',
    denied(await call('courseEdit', hrB.cookie, {
      id: course.id,
      revision: published.revision,
      title: 'Alteracao indevida QA',
      track: courseInput.track,
      minutes: 10
    }))
  )

  const finalData = (await good('data', hrA.cookie)).data

  const finalCourse = finalData.courses.find(
    item => item.id === course.id
  )

  check(
    'Titulo original preservado',
    finalCourse?.title === courseInput.title
  )

  console.log('TOTAL DE VIOLACOES:', violations.length)

  assert.equal(
    violations.length,
    0,
    'Falhas de isolamento:\n' + violations.join('\n')
  )

  console.log('PASS V43: isolamento multiempresa')

} finally {
  await rm(directory, {
    recursive: true,
    force: true
  })
}
