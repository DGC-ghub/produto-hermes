import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { db } from '../../db.server'
import { ensureTenant } from '../tenants.server'

// Usa o sendOperatorReply REAL (só o envio ao WhatsApp é simulado): a confirmação de amanhã
// não pode passar a conversa para human, senão o robô não trata o "1/2/3" do paciente (DGC-580).
vi.mock('../channels/dispatch.server', () => ({
  sendReply: vi.fn(async () => ({ status: 'sent', providerMessageId: 'wamid.conf' })),
}))

const { enviarConfirmacoesDeAmanha } = await import('./confirmacoes.server')
const { createMemoryAgenda } = await import('./memoria')
const { definirAgenda, limparAgendas } = await import('./registro')

const T = 'zzz-test-confirm-real'
const NOW = '2026-11-16T09:00:00-03:00'
let tenantId = ''

beforeAll(async () => {
  await ensureTenant({ slug: T, name: 'Clínica Teste (demo)' })
  tenantId = (await db.tenant.findUnique({ where: { slug: T } }))?.id ?? ''
})
afterEach(async () => {
  limparAgendas()
  const convs = await db.conversation.findMany({ where: { tenantId }, select: { id: true } })
  await db.message.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } })
  await db.conversation.deleteMany({ where: { tenantId } })
})
afterAll(async () => {
  await db.tenant.deleteMany({ where: { slug: T } })
})

describe('confirmação de amanhã com envio real', () => {
  it('mantém a conversa open/needs_human (não vira human)', async () => {
    const ag = createMemoryAgenda({
      hours: { open: '08:00', close: '12:00' },
      durationMin: 60,
      now: () => NOW,
    })
    definirAgenda(T, ag)
    await ag.book({ patientRef: '5511900', service: 'Limpeza', start: '2026-11-17T08:00:00-03:00' })
    await ag.book({ patientRef: '5511901', service: 'Limpeza', start: '2026-11-17T09:00:00-03:00' })
    const a = await db.conversation.create({ data: { tenantId, contactId: '5511900', status: 'open' } })
    const b = await db.conversation.create({
      data: { tenantId, contactId: '5511901', status: 'needs_human' },
    })
    const r = await enviarConfirmacoesDeAmanha(
      { tenantId, tenantSlug: T, tenantName: 'Clínica Teste (demo)' },
      NOW,
    )
    expect(r).toEqual({ enviadas: 2, falhas: 0 })
    expect((await db.conversation.findUnique({ where: { id: a.id } }))?.status).toBe('open')
    expect((await db.conversation.findUnique({ where: { id: b.id } }))?.status).toBe('needs_human')
  })
})
