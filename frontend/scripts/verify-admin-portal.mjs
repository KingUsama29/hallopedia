import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  buildAdminConversationThreads,
  buildPreviewSeedOrders,
  buildWhatsappDirectUrl,
  computeAdminAnalytics,
  countOrderUnreadByAdmin,
  filterAdminOrders,
  filterOrdersByDateRange,
  matchesAdminOrderTab,
} from '../app/data/admin-analytics.ts'
import {
  buildAdminActionQueue,
  buildAdminRevenueSeries,
  buildSmoothAreaPath,
  buildSmoothSplinePath,
  getWitaIsoDate,
  groupOrdersForKanbanBoard,
} from '../app/data/admin-timeseries.ts'
import { isValidAdminInquiry } from '../app/data/assistant-widget.ts'
import { CATALOG_PACKAGES, MEDIA_ACCOUNTS, normalizeNotaDraft } from '../app/data/catalog.ts'
import { applyPreviewAdminAction } from '../app/data/order-chat-preview.ts'
import {
  applyOrderCancellation,
  applyPreviewInvoiceAction,
  buildOrderPaymentMilestones,
} from '../app/data/order-dashboard.ts'
import { applyPaymentExpiryIfDue, createOrderRecordFromCheckout } from '../app/data/orders.ts'

const rootDir = resolve(process.cwd())
let passed = 0

function test(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  [PASS] ${name}`)
  } catch (error) {
    console.error(`  [FAIL] ${name}`)
    throw error
  }
}

console.log('Running Hallopedia Admin Operational Portal verification (02D.1 + 02D.1b)...')

const seededOrders = buildPreviewSeedOrders(MEDIA_ACCOUNTS, CATALOG_PACKAGES)

test('buildPreviewSeedOrders produces 2 realistic operational orders (DP+Brief & B2B Visit Invoice)', () => {
  assert.equal(seededOrders.length, 2)
  const dpOrder = seededOrders[0]
  const invoiceOrder = seededOrders[1]
  assert.ok(dpOrder && invoiceOrder)

  assert.equal(dpOrder.paymentSummary.scheme, 'DP')
  assert.equal(dpOrder.status, 'BRIEF_SUBMITTED')
  assert.equal(dpOrder.paymentSummary.totalIdr, 750_000)
  assert.equal(dpOrder.paymentSummary.paidIdr, 375_000)
  assert.equal(dpOrder.paymentSummary.remainingIdr, 375_000)
  assert.equal(countOrderUnreadByAdmin(dpOrder), 1)
  assert.equal(dpOrder.itemsSnapshot?.length, 2)

  assert.equal(invoiceOrder.paymentSummary.scheme, 'INVOICE')
  assert.equal(invoiceOrder.status, 'WAITING_INVOICE_APPROVAL')
  assert.equal(invoiceOrder.paymentSummary.totalIdr, 2_500_000)
  assert.equal(invoiceOrder.paymentSummary.paidIdr, 0)
  assert.equal(invoiceOrder.paymentSummary.remainingIdr, 2_500_000)
  assert.equal(invoiceOrder.serviceType, 'VISIT_PRODUCTION')
})

const unpaidBaseDraft = normalizeNotaDraft(
  {
    items: [
      {
        id: 'exp-1',
        itemKind: 'A_LA_CARTE',
        contentFormat: 'FEED_REELS',
        publicationStyle: 'SEPARATE',
        selectedAccountIds: ['hallosamarinda'],
      },
    ],
    paymentScheme: 'FULL',
  },
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
const unpaidCreated = createOrderRecordFromCheckout(
  {
    customer: {
      id: 'cust-exp',
      fullName: 'Dewi Anggraini',
      email: 'dewi@example.id',
      whatsappNumber: '081233445566',
      brandName: 'Kopi Tepian',
      createdAt: '2026-03-01T01:00:00.000Z',
    },
    draft: unpaidBaseDraft,
    brandName: 'Kopi Tepian',
    contactWhatsapp: '081233445566',
    paymentScheme: 'FULL',
    invoiceCompanyName: '',
    invoicePoNumber: '',
    targetPublishDate: '',
    targetPublishTimeWita: '',
    initialNotes: '',
  },
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(unpaidCreated.ok, true)
const pendingPaymentOrder = unpaidCreated.order
const expiredOrder = applyPaymentExpiryIfDue(pendingPaymentOrder, Date.now(), { force: true })

const cancelCreated = createOrderRecordFromCheckout(
  {
    customer: {
      id: 'cust-cancel',
      fullName: 'Budi Santoso',
      email: 'budi@example.id',
      whatsappNumber: '081299887766',
      brandName: 'Bengkel Etam',
      createdAt: '2026-03-05T01:00:00.000Z',
    },
    draft: unpaidBaseDraft,
    brandName: 'Bengkel Etam',
    contactWhatsapp: '081299887766',
    paymentScheme: 'FULL',
    invoiceCompanyName: '',
    invoicePoNumber: '',
    targetPublishDate: '',
    targetPublishTimeWita: '',
    initialNotes: '',
  },
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(cancelCreated.ok, true)
const cancelledRes = applyOrderCancellation(cancelCreated.order, 'Batal oleh pelanggan')
assert.equal(cancelledRes.ok, true)
const cancelledOrder = cancelledRes.order

test('computeAdminAnalytics excludes EXPIRED/CANCELLED, calculates collectionRate & unified needsScheduleCount', () => {
  const futureYear = new Date().getFullYear() + 1
  const futureDue = `${futureYear}-05-15`
  const approvedInv = applyPreviewInvoiceAction(seededOrders[1], 'APPROVE', { dueDateIso: futureDue })
  assert.equal(approvedInv.ok, true)

  const mixed = [seededOrders[0], approvedInv.order, pendingPaymentOrder, expiredOrder, cancelledOrder]
  const summary = computeAdminAnalytics(mixed)

  assert.equal(summary.totalOrders, 5)
  assert.equal(summary.activeOrders, 3)
  assert.equal(summary.confirmedRevenueIdr, 375_000)
  assert.equal(summary.outstandingReceivablesIdr, 3_375_000)
  assert.equal(summary.collectionRatePercent, 10)
  assert.equal(summary.pendingInvoiceCount, 0)
  // Both BRIEF_SUBMITTED and INVOICE_APPROVED must count as NEEDS_SCHEDULE & ACTION_NEEDED consistently!
  const tabNeedsSchedule = mixed.filter((o) => matchesAdminOrderTab(o, 'NEEDS_SCHEDULE')).length
  const tabActionNeeded = mixed.filter((o) => matchesAdminOrderTab(o, 'ACTION_NEEDED')).length
  assert.equal(summary.needsScheduleCount, tabNeedsSchedule)
  assert.equal(summary.needsScheduleCount, 2)
  assert.equal(tabActionNeeded, 2)
  assert.equal(summary.pipeline.pendingPayment, 1)
  assert.equal(summary.pipeline.readyForSchedule, 2)
  assert.equal(summary.pipeline.closed, 2)
})

test('filterOrdersByDateRange respects TODAY, LAST_7_DAYS, LAST_30_DAYS, CUSTOM, and ALL in WITA', () => {
  const nowMs = Date.parse('2026-04-10T04:00:00.000Z')
  const oToday = { ...seededOrders[0], id: 'o-today', createdAt: '2026-04-10T01:00:00.000Z' }
  const oFiveDays = { ...seededOrders[0], id: 'o-5d', createdAt: '2026-04-06T01:00:00.000Z' }
  const oTwentyDays = { ...seededOrders[0], id: 'o-20d', createdAt: '2026-03-25T01:00:00.000Z' }
  const oOld = { ...seededOrders[0], id: 'o-old', createdAt: '2026-02-01T01:00:00.000Z' }
  const oBad = { ...seededOrders[0], id: 'o-bad', createdAt: 'not-a-valid-date' }
  const list = [oToday, oFiveDays, oTwentyDays, oOld, oBad]

  assert.equal(filterOrdersByDateRange(list, { preset: 'TODAY', fromDate: '', toDate: '' }, nowMs).length, 1)
  assert.equal(filterOrdersByDateRange(list, { preset: 'LAST_7_DAYS', fromDate: '', toDate: '' }, nowMs).length, 2)
  assert.equal(filterOrdersByDateRange(list, { preset: 'LAST_30_DAYS', fromDate: '', toDate: '' }, nowMs).length, 3)
  assert.equal(filterOrdersByDateRange(list, { preset: 'ALL', fromDate: '', toDate: '' }, nowMs).length, 5)
  assert.equal(
    filterOrdersByDateRange(list, { preset: 'CUSTOM', fromDate: '2026-03-20', toDate: '2026-04-08' }, nowMs).length,
    2,
  )
})

test('filterAdminOrders supports queues, schemes, search, and HIGHEST_REMAINING / UNREAD_FIRST sorting', () => {
  const mixed = [...seededOrders, pendingPaymentOrder, expiredOrder, cancelledOrder]

  assert.equal(filterAdminOrders(mixed, { tab: 'PENDING_PAYMENT', scheme: 'ALL', query: '' }).length, 1)
  assert.equal(filterAdminOrders(mixed, { tab: 'INVOICE_REVIEW', scheme: 'ALL', query: '' }).length, 1)
  assert.equal(filterAdminOrders(mixed, { tab: 'CLOSED', scheme: 'ALL', query: '' }).length, 2)
  assert.equal(filterAdminOrders(mixed, { tab: 'ALL', scheme: 'DP', query: '' }).length, 1)
  assert.equal(filterAdminOrders(mixed, { tab: 'ALL', scheme: 'ALL', query: 'mahakam' }).length, 1)

  const byRemaining = filterAdminOrders(seededOrders, { tab: 'ALL', scheme: 'ALL', query: '', sortBy: 'HIGHEST_REMAINING' })
  assert.equal(byRemaining[0]?.id, seededOrders[1]?.id)

  const byUnread = filterAdminOrders(seededOrders, { tab: 'ALL', scheme: 'ALL', query: '', sortBy: 'UNREAD_FIRST' })
  assert.equal(byUnread[0]?.id, seededOrders[0]?.id)
})

test('buildAdminConversationThreads prioritizes unread customer messages above newer read threads', () => {
  const olderUnread = {
    ...seededOrders[0],
    updatedAt: '2026-04-01T01:00:00.000Z',
  }
  const newerRead = {
    ...seededOrders[1],
    updatedAt: '2026-04-10T10:00:00.000Z',
    messages: seededOrders[1].messages.map((m) => ({ ...m, readByAdmin: true })),
  }
  const threads = buildAdminConversationThreads([newerRead, olderUnread])
  assert.equal(threads[0]?.orderId, olderUnread.id)
  assert.equal(threads[0]?.unreadByAdminCount, 1)
})

test('Payment/Invoice Gate: blocks CONFIRM_SCHEDULE & MARK_PUBLISHED on PENDING_PAYMENT and WAITING_INVOICE_APPROVAL', () => {
  const blockPendingSchedule = applyPreviewAdminAction(pendingPaymentOrder, {
    type: 'CONFIRM_SCHEDULE',
    date: '2026-06-20',
    timeWita: '19:00',
  })
  assert.equal(blockPendingSchedule.ok, false)

  const blockPendingPublish = applyPreviewAdminAction(pendingPaymentOrder, {
    type: 'MARK_PUBLISHED',
    instagramUrl: 'https://www.instagram.com/reel/HallopediaTest2026/',
  })
  assert.equal(blockPendingPublish.ok, false)

  const blockUnapprovedInvSchedule = applyPreviewAdminAction(seededOrders[1], {
    type: 'CONFIRM_SCHEDULE',
    date: '2026-06-20',
    timeWita: '10:00',
  })
  assert.equal(blockUnapprovedInvSchedule.ok, false)

  // Chat reply MUST still be permitted on PENDING_PAYMENT / WAITING_INVOICE_APPROVAL
  const allowChatOnPending = applyPreviewAdminAction(pendingPaymentOrder, {
    type: 'REPLY_CHAT',
    text: 'Halo Kak, silakan selesaikan pembayaran ya.',
  })
  assert.equal(allowChatOnPending.ok, true)
})

test('Invoice APPROVE/SETTLE & Admin Reject/Cancel Order with actor=ADMIN audit trail', () => {
  const invOrder = seededOrders[1]
  const rejected = applyOrderCancellation(invOrder, 'Nomor PO tidak ditemukan', { actor: 'ADMIN' })
  assert.equal(rejected.ok, true)
  assert.equal(rejected.order.status, 'CANCELLED')
  const lastRejectMsg = rejected.order.messages[rejected.order.messages.length - 1]
  assert.equal(lastRejectMsg?.senderRole, 'ADMIN')
  assert.equal(lastRejectMsg?.readByCustomer, false)

  // Already paid DP order CANNOT be cancelled by Admin
  const blockedDpCancel = applyOrderCancellation(seededOrders[0], 'Coba batal', { actor: 'ADMIN' })
  assert.equal(blockedDpCancel.ok, false)

  // Past or malformed Invoice due dates MUST be rejected
  const blockedPastDue = applyPreviewInvoiceAction(invOrder, 'APPROVE', { dueDateIso: '2020-01-01' })
  assert.equal(blockedPastDue.ok, false)
  const blockedBadDue = applyPreviewInvoiceAction(invOrder, 'APPROVE', { dueDateIso: 'not-a-date' })
  assert.equal(blockedBadDue.ok, false)

  const futureYear = new Date().getFullYear() + 1
  const futureDue = `${futureYear}-05-15`
  const approved = applyPreviewInvoiceAction(invOrder, 'APPROVE', { dueDateIso: futureDue })
  assert.equal(approved.ok, true)
  assert.equal(approved.order.status, 'INVOICE_APPROVED')
  assert.equal(approved.order.paymentSummary.invoiceDueAt, futureDue)
  assert.equal(approved.order.statusLogs[0]?.note.includes(futureDue), false, 'Audit log must not leak raw ISO date')
  assert.equal(approved.order.statusLogs[0]?.note.includes(`15 Mei ${futureYear}`), true)
  const invMilestones = buildOrderPaymentMilestones(approved.order)
  assert.equal(invMilestones[1]?.detailLabel.includes('Jatuh tempo'), true)
  assert.equal(invMilestones[1]?.detailLabel.includes(`15 Mei ${futureYear}`), true)

  const settled = applyPreviewInvoiceAction(approved.order, 'SETTLE')
  assert.equal(settled.ok, true)
  assert.equal(settled.order.status, 'PAID')
  assert.equal(settled.order.paymentSummary.remainingIdr, 0)
})

test('Admin operational actions (chat read/reply, WITA schedule confirm, IG publish) & WA/Inquiry helpers', () => {
  const dpOrder = seededOrders[0]
  assert.equal(countOrderUnreadByAdmin(dpOrder), 1)

  const replied = applyPreviewAdminAction(dpOrder, {
    type: 'REPLY_CHAT',
    text: 'Halo Kak, jadwal kami kunci besok ya.',
  })
  assert.equal(replied.ok, true)
  assert.equal(countOrderUnreadByAdmin(replied.order), 0)

  const scheduled = applyPreviewAdminAction(replied.order, {
    type: 'CONFIRM_SCHEDULE',
    date: '2026-06-20',
    timeWita: '19:00',
  })
  assert.equal(scheduled.ok, true)
  assert.equal(scheduled.order.status, 'SCHEDULED')
  assert.equal(matchesAdminOrderTab(scheduled.order, 'SCHEDULED'), true)

  const badIg = applyPreviewAdminAction(scheduled.order, {
    type: 'MARK_PUBLISHED',
    instagramUrl: 'https://evil.example.com/reel/123',
  })
  assert.equal(badIg.ok, false)

  const published = applyPreviewAdminAction(scheduled.order, {
    type: 'MARK_PUBLISHED',
    instagramUrl: 'https://www.instagram.com/reel/HallopediaTest2026/',
  })
  assert.equal(published.ok, true)
  assert.equal(published.order.status, 'PUBLISHED')

  assert.equal(buildWhatsappDirectUrl('0812-5500-8899'), 'https://wa.me/6281255008899')
  assert.equal(buildWhatsappDirectUrl('bukan-nomor@mail.id'), null)

  assert.equal(
    isValidAdminInquiry({
      id: 'inq-1',
      contact: '081255008899',
      packageContext: 'All In 1',
      message: 'Halo Admin',
      createdAtLabel: '14.00',
      status: 'RESOLVED',
      adminReply: 'Siap dibantu',
    }),
    true,
  )
})

test('02D.1c time-series, monotonic spline bounds, action queue & Kanban board grouping', () => {
  const nowMs = Date.parse('2026-04-10T04:00:00.000Z')
  const o1 = { ...seededOrders[0], createdAt: '2026-04-10T01:00:00.000Z' }
  const o2 = { ...seededOrders[1], createdAt: '2026-04-08T01:00:00.000Z' }
  const oCorruptDate = { ...seededOrders[0], id: 'ord-corrupt-date', createdAt: 'invalid-iso-date' }
  const series7d = buildAdminRevenueSeries([o1, o2, oCorruptDate, expiredOrder, cancelledOrder], '7D', nowMs)
  assert.equal(series7d.length, 7)
  const totalConfirmed = series7d.reduce((s, p) => s + p.confirmedIdr, 0)
  const totalGross = series7d.reduce((s, p) => s + p.grossIdr, 0)
  assert.equal(totalConfirmed, 375_000)
  assert.equal(totalGross, 3_250_000)

  // Regression guard: ALL window must NEVER generate a synthetic future date bucket (tomorrow)
  const todayWita = getWitaIsoDate(nowMs)
  const sameDayOrders = [
    { ...seededOrders[0], createdAt: '2026-04-10T01:00:00.000Z' },
    { ...seededOrders[1], createdAt: '2026-04-10T02:00:00.000Z' },
  ]
  const seriesAllSameDay = buildAdminRevenueSeries(sameDayOrders, 'ALL', nowMs)
  assert.ok(seriesAllSameDay.length >= 2)
  assert.equal(
    seriesAllSameDay[seriesAllSameDay.length - 1]?.dateIso,
    todayWita,
    'ALL window must terminate strictly on today (WITA), never tomorrow',
  )
  assert.equal(
    seriesAllSameDay.every((pt) => pt.dateIso <= todayWita),
    true,
    'No bucket in ALL window may exceed todayWita',
  )
  assert.equal(
    seriesAllSameDay[seriesAllSameDay.length - 1]?.grossIdr,
    3_250_000,
    'Same-day order value must accumulate on the final today bucket without trailing zero drop',
  )

  // Monotonic Bezier must never overshoot below yMax=166 or above yMin=18
  const pts = [
    { x: 52, y: 166 },
    { x: 150, y: 166 },
    { x: 250, y: 40 },
    { x: 350, y: 166 },
  ]
  const path = buildSmoothSplinePath(pts, 18, 166)
  assert.equal(path.startsWith('M 52.0 166.0'), true)
  const area = buildSmoothAreaPath(pts, 18, 166)
  assert.equal(area.endsWith('Z'), true)
  const pairs = [...path.matchAll(/(-?\d+\.\d+)\s+(-?\d+\.\d+)/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
  }))
  assert.ok(pairs.length >= 4)
  assert.equal(pairs.every((p) => p.y >= 18 && p.y <= 166), true)

  const queue = buildAdminActionQueue(seededOrders, [
    {
      id: 'inq-q1',
      contact: '081255667788',
      packageContext: null,
      message: 'Tanya paket Visit',
      createdAtLabel: '15.00',
      status: 'WAITING_ADMIN',
    },
  ])
  assert.ok(queue.some((i) => i.kind === 'INVOICE_REVIEW'))
  const unreadChatItem = queue.find((i) => i.kind === 'UNREAD_CHAT')
  assert.ok(unreadChatItem)
  assert.equal(
    unreadChatItem.to,
    `/admin/conversations?orderId=${encodeURIComponent(seededOrders[0].id)}`,
    'UNREAD_CHAT queue item must deep-link to the exact order thread via ?orderId=',
  )
  assert.ok(queue.some((i) => i.kind === 'PRE_INQUIRY'))
  assert.ok(queue.some((i) => i.kind === 'NEEDS_SCHEDULE'))

  // 04E: Approved Invoice due today must surface in Admin Action Queue with HIGH urgency
  const todayIso = getWitaIsoDate(Date.now())
  const approvedDueToday = applyPreviewInvoiceAction(seededOrders[1], 'APPROVE', { dueDateIso: todayIso })
  assert.equal(approvedDueToday.ok, true)
  const dueQueue = buildAdminActionQueue([approvedDueToday.order], [])
  const dueItem = dueQueue.find((i) => i.kind === 'INVOICE_DUE')
  assert.ok(dueItem, 'Approved Invoice due today must appear in Admin Action Queue')
  assert.equal(dueItem.urgency, 'HIGH')

  const boardCols = groupOrdersForKanbanBoard([...seededOrders, expiredOrder, cancelledOrder])
  assert.equal(boardCols.length, 4)
  assert.equal(boardCols[0]?.orders.length, 1) // WAITING_INVOICE_APPROVAL
  assert.equal(boardCols[1]?.orders.length, 1) // BRIEF_SUBMITTED
  assert.equal(boardCols[2]?.orders.length, 0)
  assert.equal(boardCols[3]?.orders.length, 0)
})

function collectVueFiles(dirPath) {
  const results = []
  for (const entry of readdirSync(dirPath)) {
    const full = join(dirPath, entry)
    if (statSync(full).isDirectory()) {
      results.push(...collectVueFiles(full))
    } else if (entry.endsWith('.vue')) {
      results.push(full)
    }
  }
  return results
}

test('Architecture guardrails: zero localStorage/v-html in Admin Vue files & zero /admin link on customer pages', () => {
  const adminVueFiles = [
    resolve(rootDir, 'app/layouts/admin.vue'),
    ...collectVueFiles(resolve(rootDir, 'app/pages/admin')),
    ...collectVueFiles(resolve(rootDir, 'app/components/admin')),
  ]
  for (const file of adminVueFiles) {
    const content = readFileSync(file, 'utf8')
    assert.equal(content.includes('localStorage'), false, `Direct localStorage found in ${file}`)
    assert.equal(content.includes('v-html'), false, `Unsafe v-html found in ${file}`)
  }

  const adminLayout = readFileSync(resolve(rootDir, 'app/layouts/admin.vue'), 'utf8')
  assert.equal(adminLayout.includes('/admin/schedules'), true, 'Active route /admin/schedules must be wired in admin layout (02D.2)')
  assert.equal(adminLayout.includes('/admin/catalog'), true, 'Active route /admin/catalog must be wired in admin layout (02D.2)')

  const schedulesPage = readFileSync(resolve(rootDir, 'app/pages/admin/schedules.vue'), 'utf8')
  const catalogPage = readFileSync(resolve(rootDir, 'app/pages/admin/catalog.vue'), 'utf8')
  assert.equal(schedulesPage.includes("middleware: 'admin-auth'"), true, '/admin/schedules must guard via admin-auth middleware')
  assert.equal(catalogPage.includes("middleware: 'admin-auth'"), true, '/admin/catalog must guard via admin-auth middleware')

  const nuxtConfig = readFileSync(resolve(rootDir, 'nuxt.config.ts'), 'utf8')
  assert.equal(
    nuxtConfig.includes('./app/**/*.{vue,js,ts}'),
    true,
    'nuxt.config.ts must scan app/**/*.{vue,js,ts} so Tailwind classes in app/data/*.ts are never purged',
  )

  const orderDetailVue = readFileSync(resolve(rootDir, 'app/pages/admin/orders/[id].vue'), 'utf8')
  assert.equal(orderDetailVue.includes('no-print space-y-5'), true, 'Chat/Audit right column must be hidden on print')
  assert.equal(
    orderDetailVue.includes('print:text-[#0b0b0b]">Batas Pembayaran 12 Jam:'),
    true,
    '12-hour payment expiry notice must have print contrast override',
  )

  const schedulePanelVue = readFileSync(
    resolve(rootDir, 'app/components/admin/AdminOrderSchedulePanel.vue'),
    'utf8',
  ).replace(/\r\n/g, '\n')
  assert.equal(
    schedulePanelVue.includes('v-else-if="isAwaitingPaymentOrApproval"\n      class="no-print'),
    true,
    'Operational schedule lock banner must be hidden on print (no-print)',
  )
  assert.equal(
    schedulePanelVue.includes('Tidak ada slot tayang karena pesanan berstatus'),
    true,
    'Schedule panel must show accurate closed-order empty slot copy',
  )

  const billingPanelVue = readFileSync(
    resolve(rootDir, 'app/components/admin/AdminOrderBillingPanel.vue'),
    'utf8',
  )
  assert.equal(
    billingPanelVue.includes("'Invoice Dibatalkan'"),
    true,
    'Billing header badge must show Invoice Dibatalkan when cancelled',
  )
  assert.equal(
    billingPanelVue.includes('print:text-[#0b0b0b]'),
    true,
    'Milestone DONE/ACTIVE badges must have print ink contrast override',
  )

  const adminPrefsTs = readFileSync(resolve(rootDir, 'app/composables/useAdminPreferences.ts'), 'utf8')
  assert.equal(
    adminPrefsTs.includes('await nextTick()'),
    true,
    'useAdminPreferences.ts must await nextTick() inside startViewTransition for clean circular reveal snapshots',
  )

  const adminThemeCss = readFileSync(resolve(rootDir, 'app/assets/css/admin-theme.css'), 'utf8')
  assert.equal(adminThemeCss.includes('color-scheme: dark'), true, 'admin-theme.css must declare dark color-scheme')
  assert.equal(
    adminThemeCss.includes("[data-admin-theme='dark'] .adm-badge-emerald"),
    true,
    'admin-theme.css must define adaptive Dark Mode status badge overrides',
  )
  assert.equal(
    adminThemeCss.includes('--adm-success-text: #34d399'),
    true,
    'admin-theme.css must define WCAG AA+ Dark Mode --adm-success-text token',
  )
  assert.equal(
    adminThemeCss.includes('@media print') &&
      adminThemeCss.includes("[data-admin-theme='dark']") &&
      adminThemeCss.includes('  .adm-badge-dark,'),
    true,
    'admin-theme.css must reset Dark Mode tokens and bare .adm-badge-dark to Light Paper inside @media print',
  )
  assert.equal(
    adminThemeCss.includes('.admin-theme-root :where(a, button, input, select, textarea):focus-visible'),
    true,
    'admin-theme.css must provide global WCAG 2.4.7 focus-visible outline across Light & Dark Mode',
  )

  const revenueChartVue = readFileSync(resolve(rootDir, 'app/components/admin/AdminRevenueChart.vue'), 'utf8')
  assert.equal(
    revenueChartVue.includes('role="group"'),
    true,
    'AdminRevenueChart SVG with interactive button children must use role="group" instead of role="img"',
  )
  assert.equal(
    revenueChartVue.includes('role="img"'),
    false,
    'AdminRevenueChart SVG must not use role="img" around interactive hit targets',
  )

  const publicFiles = [
    resolve(rootDir, 'app/pages/index.vue'),
    resolve(rootDir, 'app/pages/login.vue'),
    resolve(rootDir, 'app/components/hero/HeroNavbar.vue'),
    resolve(rootDir, 'app/components/sections/AppFooter.vue'),
  ]
  for (const file of publicFiles) {
    const content = readFileSync(file, 'utf8')
    assert.equal(content.includes('/admin'), false, `Unexpected /admin link found in public file ${file}`)
  }
})

console.log(`All ${passed} Admin Operational Portal tests passed.`)
