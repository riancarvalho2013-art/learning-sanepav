
/* Learning Academy V43 - Tenant authorization policy */

const MANAGEMENT_ROLES = new Set([
  'Administrador',
  'RH/DHO'
])

function guard(condition, message, status = 403) {
  if (!condition) {
    throw Object.assign(new Error(message), { status })
  }
}

export function activeCompanyIds(state) {
  return new Set(
    (state.organization?.companies || [])
      .filter(company =>
        company.active !== false &&
        company.active !== 0
      )
      .map(company => company.id)
      .filter(Boolean)
  )
}

export function personCompany(state, personId) {
  const companyId = state.organization
    ?.assignments?.get(personId)?.company_id

  return activeCompanyIds(state).has(companyId)
    ? companyId
    : null
}

export function allowedTenantIds(state, user) {
  const active = activeCompanyIds(state)
  const allowed = new Set()

  if (!user?.active) return allowed

  if (user.role === 'Administrador') {
    return active
  }

  const own = personCompany(state, user.id)

  if (own) allowed.add(own)

  if (['RH/DHO', 'Diretoria'].includes(user.role)) {
    for (const grant of state.organization?.grants || []) {
      if (
        grant.person_id === user.id &&
        active.has(grant.company_id)
      ) {
        allowed.add(grant.company_id)
      }
    }
  }

  return allowed
}

export function canAccessTenant(state, user, companyId) {
  return Boolean(
    companyId &&
    allowedTenantIds(state, user).has(companyId)
  )
}

export function requireTenant(state, user, companyId) {
  guard(
    canAccessTenant(state, user, companyId),
    'Empresa fora do seu escopo.'
  )

  return companyId
}

export function resolveCreationTenant(
  state,
  user,
  requestedCompanyId
) {
  guard(
    user?.active && MANAGEMENT_ROLES.has(user.role),
    'Permissao insuficiente.'
  )

  const allowed = allowedTenantIds(state, user)

  if (requestedCompanyId !== undefined) {
    return requireTenant(state, user, requestedCompanyId)
  }

  guard(
    allowed.size === 1,
    'Selecione explicitamente uma empresa autorizada.'
  )

  return [...allowed][0]
}

export function canManageTenantResource(
  state,
  user,
  resource
) {
  if (
    !resource ||
    !user?.active ||
    !MANAGEMENT_ROLES.has(user.role)
  ) {
    return false
  }

  // Legacy resources remain restricted to global administration.
  if (!resource.companyId) {
    return user.role === 'Administrador'
  }

  return canAccessTenant(
    state,
    user,
    resource.companyId
  )
}

export function requireTenantManagement(
  state,
  user,
  resource
) {
  guard(
    canManageTenantResource(state, user, resource),
    'Recurso fora do seu escopo empresarial.'
  )

  return resource
}

export function canAccessTenantResource(
  state,
  user,
  resource
) {
  if (!resource || !user?.active) return false

  if (!resource.companyId) {
    return user.role === 'Administrador'
  }

  return canAccessTenant(
    state,
    user,
    resource.companyId
  )
}

export function resourceMatchesCompany(
  state,
  resource,
  companyId
) {
  return Boolean(
    resource?.companyId &&
    companyId &&
    resource.companyId === companyId &&
    activeCompanyIds(state).has(companyId)
  )
}

export function requireResourceCompany(
  state,
  resource,
  companyId
) {
  guard(
    resourceMatchesCompany(state, resource, companyId),
    'Recurso indisponivel para esta empresa.'
  )

  return resource
}

export function requireTenantRecipient(
  state,
  resource,
  personId
) {
  const companyId = personCompany(state, personId)

  guard(
    companyId &&
    resourceMatchesCompany(state, resource, companyId),
    'Colaborador fora da empresa autorizada.'
  )

  return companyId
}

export function requireSameTenantResources(
  state,
  companyId,
  resources
) {
  guard(
    Array.isArray(resources) && resources.length > 0,
    'Selecione recursos validos.',
    400
  )

  for (const resource of resources) {
    requireResourceCompany(
      state,
      resource,
      companyId
    )
  }

  return true
}
