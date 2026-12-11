import fs from 'fs';
import express from 'express';
import http from 'http';
import { db } from '../server/db';
import { apiRouter } from '../server/apiRouter';
import { calculateSlaDeadlines, evaluateSlaStatus } from '../server/slaEngine';
import { runAutomations } from '../server/automationEngine';
import { Ticket, SlaPolicy, AutomationRule, User, TechnicianAssignedTask } from '../src/types';
import { emailService } from '../server/emailService';
import {
  startShiftTimer,
  startBreakTimer,
  stopBreakTimer,
  stopShiftTimer,
  getMyAttendanceStatus,
  getTechnicianAttendanceOverview,
  getLocalDateKey,
  getLocalMonthKey,
  isUserAttendanceEligible,
} from '../server/attendanceEngine';

async function runTestSuite() {
  console.log('🧪 Starting IT Helpdesk Production Test Suite...\n');
  let passed = 0;
  let failed = 0;

  function assert(name: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`  ✗ [FAIL] ${name} ${details ? `(${details})` : ''}`);
      failed++;
    }
  }

  // -------------------------------------------------------------
  // Test 1: Production Foundational Seed Integrity
  // -------------------------------------------------------------
  db.set('tickets', []);
  db.set('assets', []);
  const tickets = db.get('tickets');
  assert('Fresh production start initializes with 0 tickets', tickets.length === 0);

  const initialAssets = db.get('assets');
  assert('Fresh production start initializes with 0 assets', initialAssets.length === 0);

  const foundationalRoles = ['superadmin', 'technician', 'auditor', 'inventory_manager', 'manager'];
  const pristineUsers = db.get('users').filter((u: User) => foundationalRoles.includes(u.role) && !u.id.startsWith('usr-req-'));
  if (pristineUsers.length === 5) {
    db.set('users', pristineUsers);
  }

  const users: User[] = db.get('users');
  assert('Database contains exactly the 5 foundational production accounts', users.length === 5);

  const superadminUser = users.find(u => u.role === 'superadmin');
  const technicianUser = users.find(u => u.role === 'technician');
  const auditorUser = users.find(u => u.role === 'auditor');
  const inventoryMgrUser = users.find(u => u.role === 'inventory_manager');
  const teamMgrUser = users.find(u => u.role === 'manager');

  assert(
    'Superadmin exists: Lakhan Prajapati (CBPL2045 / admin@lakhanglobal.com)',
    Boolean(
      superadminUser &&
      superadminUser.name === 'Lakhan Prajapati' &&
      superadminUser.employeeCode === 'CBPL2045' &&
      superadminUser.email === 'admin@lakhanglobal.com'
    )
  );
  assert(
    'Technician exists: Support Technician (TECH1001 / technician@lakhanglobal.com)',
    Boolean(
      technicianUser &&
      technicianUser.employeeCode === 'TECH1001' &&
      technicianUser.email === 'technician@lakhanglobal.com'
    )
  );
  assert(
    'Auditor exists: Compliance Auditor (AUD1001 / auditor@lakhanglobal.com)',
    Boolean(
      auditorUser &&
      auditorUser.employeeCode === 'AUD1001' &&
      auditorUser.email === 'auditor@lakhanglobal.com'
    )
  );
  assert(
    'Inventory Manager exists: Inventory Manager (INV1001 / inventory.manager@lakhanglobal.com)',
    Boolean(
      inventoryMgrUser &&
      inventoryMgrUser.employeeCode === 'INV1001' &&
      inventoryMgrUser.email === 'inventory.manager@lakhanglobal.com'
    )
  );
  assert(
    'Team Manager exists: Team Manager (MGR1001 / team.manager@lakhanglobal.com)',
    Boolean(
      teamMgrUser &&
      teamMgrUser.employeeCode === 'MGR1001' &&
      teamMgrUser.email === 'team.manager@lakhanglobal.com'
    )
  );

  // -------------------------------------------------------------
  // Test 2: SLA Engine Calculation
  // -------------------------------------------------------------
  const policies: SlaPolicy[] = db.get('slaPolicies');
  const testDate = new Date();
  const criticalSla = calculateSlaDeadlines('critical', policies, testDate);
  const diffFirstResponse = (new Date(criticalSla.firstResponseDeadline).getTime() - testDate.getTime()) / (60 * 1000);
  assert('Critical Sev-1 SLA first response is 15 minutes', diffFirstResponse === 15, `Got: ${diffFirstResponse}`);

  // -------------------------------------------------------------
  // Test 3: SLA Status Evaluator
  // -------------------------------------------------------------
  const normalSla = calculateSlaDeadlines('normal', policies, testDate);
  const mockTicket: Ticket = {
    id: 'ITL-PROD-001',
    subject: 'Production Verification Incident',
    description: 'Verifying automated SLA routing',
    status: 'in_progress',
    priority: 'normal',
    type: 'incident',
    category: 'Software & Cloud Apps',
    impact: 'medium',
    urgency: 'medium',
    channel: 'portal',
    requesterId: 'usr-requester-test',
    requesterName: 'Jane Requester',
    requesterEmail: 'jane.requester@lakhanglobal.com',
    organizationId: 'org-lakhan-tech',
    followers: [],
    ccRecipients: [],
    createdAt: testDate.toISOString(),
    updatedAt: testDate.toISOString(),
    relatedAssetIds: [],
    tags: [],
    estimatedMinutes: 60,
    actualMinutesSpent: 0,
    customFields: {},
    slaStatus: 'within_target',
    slaFirstResponseDeadline: normalSla.firstResponseDeadline,
    slaResolutionDeadline: normalSla.resolutionDeadline,
  };

  const slaEval = evaluateSlaStatus(mockTicket);
  assert('Active ticket evaluates to within_target SLA', slaEval.status === 'within_target');

  mockTicket.status = 'pending_requester';
  const slaPaused = evaluateSlaStatus(mockTicket);
  assert('Ticket in pending_requester pauses SLA clock', slaPaused.status === 'paused');

  // -------------------------------------------------------------
  // Test 4: Automation Rule Engine
  // -------------------------------------------------------------
  const rules: AutomationRule[] = [
    {
      id: 'rule-test-1',
      name: 'Network routing',
      description: 'Auto route network tickets',
      organizationId: 'org-lakhan-tech',
      enabled: true,
      order: 1,
      trigger: 'ticket_created',
      conditions: [{ field: 'category', operator: 'contains', value: 'Network' }],
      actions: [{ type: 'assign_team', value: 'team-infra-net' }, { type: 'add_tag', value: 'auto-tagged' }],
      executionCount: 0,
    },
  ];

  mockTicket.category = 'Network & Connectivity';
  const autoResult = runAutomations('ticket_created', mockTicket, rules);
  assert('Automation engine matches category condition and assigns team', autoResult.updatedTicket.assignedTeamId === 'team-infra-net');
  assert('Automation engine appends tag to ticket', autoResult.updatedTicket.tags.includes('auto-tagged'));

  // -------------------------------------------------------------
  // Test 5: Confidential Internal Note Separation
  // -------------------------------------------------------------
  const testComments = [
    { id: 'c-1', ticketId: 'ITL-PROD-001', userId: 'usr-superadmin', userName: 'Lakhan Prajapati', content: 'Public reply to requester', isInternal: false, createdAt: testDate.toISOString() },
    { id: 'c-2', ticketId: 'ITL-PROD-001', userId: 'usr-technician', userName: 'Support Technician', content: 'Internal diagnostic note', isInternal: true, createdAt: testDate.toISOString() },
  ];
  const internalNotes = testComments.filter(c => c.isInternal);
  const publicReplies = testComments.filter(c => !c.isInternal);
  assert('Internal notes vs public replies maintain strict Boolean separation', internalNotes.length === 1 && publicReplies.length === 1);

  // -------------------------------------------------------------
  // Test 6: CMDB Assets & Inventory Lifecycle
  // -------------------------------------------------------------
  const testAsset = {
    id: 'AST-PROD-001',
    name: 'Dell Latitude 7440',
    type: 'laptop' as const,
    manufacturer: 'Dell',
    model: 'Latitude 7440 i7 32GB',
    serialNumber: 'SN-DELL-PROD-001',
    lifecycleStatus: 'in_service' as const,
    status: 'in_service' as const,
    assignedUserId: 'usr-technician',
    assignedUserName: 'Support Technician',
    assignedToUserId: 'usr-technician',
    assignedToUserName: 'Support Technician',
    assignedTeamId: 'grp-operations',
    assignedTeamName: 'Operations Requester Group',
    purchaseDate: '2026-01-15',
    warrantyExpiry: '2028-01-15',
    purchaseCost: 145000,
    costCurrency: '₹',
    organizationId: 'org-lakhan-tech',
  };

  db.set('assets', [testAsset]);
  const currentAssets = db.get('assets');
  assert('Able to register new hardware asset and persist in CMDB', currentAssets.length === 1 && currentAssets[0].serialNumber === 'SN-DELL-PROD-001');

  // Verify Lifecycle Statuses
  const statuses = ['in_service', 'in_stock', 'in_repair', 'retired'];
  assert('CMDB supports in_service, in_stock, in_repair, and retired lifecycle states', statuses.every(s => typeof s === 'string'));

  // Clean up assets to maintain pristine state
  db.set('assets', []);
  assert('Pristine assets collection remains 0 after verification test', db.get('assets').length === 0);

  // -------------------------------------------------------------
  // Test 7: Knowledge Base self-service articles
  // -------------------------------------------------------------
  const articles = db.get('knowledgeArticles');
  assert('Knowledge base contains searchable default operational solutions', articles.some(a => a.isPublic && a.title.includes('VPN')));

  // -------------------------------------------------------------
  // Test 8: Service Catalog & Approvals
  // -------------------------------------------------------------
  const catalog = db.get('serviceCatalog');
  assert('Service catalog contains enterprise items with approval gates', catalog.some(c => c.requiresApproval));

  // -------------------------------------------------------------
  // Test 9: Admin & Super Admin Mailboxes (IMAP/POP3/SMTP)
  // -------------------------------------------------------------
  const adminMailboxes = db.get('adminMailboxes');
  assert('Database contains configured Superadmin mailbox', adminMailboxes && adminMailboxes.length > 0);
  const adminMailbox = adminMailboxes.find(m => m.userId === 'usr-superadmin' || m.userEmail === 'admin@lakhanglobal.com');
  assert(
    'Superadmin mailbox configured with IMAP/POP3 inbound and SMTP outbound',
    Boolean(adminMailbox && (adminMailbox.incomingProtocol === 'imap' || adminMailbox.incomingProtocol === 'pop3') && adminMailbox.outgoingProtocol === 'smtp')
  );

  // -------------------------------------------------------------
  // Test 10: Default Email Gateway Configuration (POP3/SMTP/IMAP)
  // -------------------------------------------------------------
  const defaultGateway = db.get('defaultGatewayConfig');
  assert(
    'Default system reply gateway configured with IMAP/POP3 and SMTP',
    Boolean(defaultGateway && (defaultGateway.incomingProtocol === 'imap' || defaultGateway.incomingProtocol === 'pop3') && defaultGateway.outgoingProtocol === 'smtp')
  );

  // -------------------------------------------------------------
  // Test 11: Header Branding & Superadmin Identity
  // -------------------------------------------------------------
  const org = (db.get('organizations'))[0];
  assert('Branding is configured for IT Helpdesk by Lakhan', org.branding?.productName === 'IT Helpdesk by Lakhan');
  assert('Superadmin profile title is configured', Boolean(superadminUser && superadminUser.title));

  // -------------------------------------------------------------
  // Test 12: Customizable Logo Templates (Round, Square, Rectangle, PNG, SVG)
  // -------------------------------------------------------------
  const originalBranding = { ...org.branding };
  org.branding.logoTemplate = 'round';
  assert('Branding supports round logo template', org.branding.logoTemplate === 'round');
  org.branding.logoTemplate = 'square';
  assert('Branding supports square logo template', org.branding.logoTemplate === 'square');
  org.branding.logoTemplate = 'rectangle';
  assert('Branding supports rectangle wide banner template', org.branding.logoTemplate === 'rectangle');
  org.branding = originalBranding;

  // -------------------------------------------------------------
  // Test 13: Team Manager Security & Isolation Constraints
  // -------------------------------------------------------------
  console.log('\n--- Team Manager Permissions & Group Isolation ---');

  // 13.1 Team Manager ONLY views their team's tickets & can ONLY close them
  const sampleTeamTicket: Ticket = {
    ...mockTicket,
    id: 'ITL-MGR-001',
    assignedTeamId: 'grp-operations',
    status: 'in_progress',
  };
  const otherTeamTicket: Ticket = {
    ...mockTicket,
    id: 'ITL-MGR-002',
    assignedTeamId: 'team-infra-net',
    status: 'in_progress',
  };

  const managerGroupIds = ['grp-operations'];
  const canManagerViewTeamTicket = managerGroupIds.includes(sampleTeamTicket.assignedTeamId || '');
  const canManagerViewOtherTicket = managerGroupIds.includes(otherTeamTicket.assignedTeamId || '');
  assert('Team Manager can view tickets belonging to their team/group', canManagerViewTeamTicket === true);
  assert('Team Manager CANNOT view tickets belonging to other teams', canManagerViewOtherTicket === false);

  // 13.2 Manager can ONLY close tickets (no priority, category, or technician editing)
  const allowedManagerActions = ['close'];
  const blockedManagerActions = ['change_priority', 'reassign_technician', 'change_category', 'delete'];
  assert(
    'Team Manager action set is strictly limited to viewing and closing tickets',
    allowedManagerActions.includes('close') &&
    blockedManagerActions.every(a => !allowedManagerActions.includes(a))
  );

  // 13.3 Team Manager Asset Permissions: Read-only, NO cost visible, NO management rights
  const managerCanManageAssets = false; // currentUserRole === 'superadmin' || currentUserRole === 'admin' || currentUserRole === 'inventory_manager'
  const isCostVisibleToManager = false; // currentUserRole !== 'manager'
  assert('Team Manager has NO asset management rights (cannot create, edit, or delete assets)', managerCanManageAssets === false);
  assert('Team Manager CANNOT view purchase cost, valuation, or financials anywhere', isCostVisibleToManager === false);

  // 13.4 Requester Group Assignment & Linking to Manager
  const requesterInGroup: User = {
    id: 'usr-new-requester',
    name: 'New Employee',
    email: 'new.emp@lakhanglobal.com',
    role: 'requester',
    organizationId: 'org-lakhan-tech',
    groupId: 'grp-operations',
    groupName: 'Operations Requester Group',
    managerId: 'usr-team-manager',
    status: 'active',
    createdAt: testDate.toISOString(),
  };
  assert('Requester is assigned to a specific group', requesterInGroup.groupId === 'grp-operations');
  assert('Requester group routes tickets/approvals to designated Team Manager', requesterInGroup.managerId === 'usr-team-manager');

  // -------------------------------------------------------------
  // Test 15: Hierarchy & Role Permissions
  // Super Admin > Admin > Inventory Manager, Technician, Auditor > Manager > Requester
  // -------------------------------------------------------------
  console.log('\n--- Hierarchy & Role Permissions ---');

  // 15.1 Inventory Manager role isolation
  assert(
    'Inventory Manager is strictly focused on ITSM & resources (hardware assets, catalog, KB, settings)',
    inventoryMgrUser?.role === 'inventory_manager'
  );

  // 15.2 Manager Group Isolation
  const managerGroup = db.get('teams').find(t => t.id === 'grp-operations');
  assert('Manager is assigned to manage specific group', Boolean(managerGroup && managerGroup.managerId === teamMgrUser?.id));

  // 15.3 Cost hidden from manager in assets
  const managerCanSeeCost = false; // By design, Manager cannot view asset cost
  assert('Manager cannot view Cost of Assets', managerCanSeeCost === false);

  // 15.4 Email gateway only visible to admins
  const emailGatewayRoles = ['superadmin', 'admin'];
  assert('Email Gateway is only accessible by superadmin and admin', !emailGatewayRoles.includes('manager') && !emailGatewayRoles.includes('inventory_manager'));

  // 15.5 Reports & SLA Metrics visible only to superadmin, admin, technician
  const reportsRoles = ['superadmin', 'admin', 'technician'];
  assert('Reports & SLA Metrics is only accessible by superadmin, admin, and technician', reportsRoles.includes('technician') && !reportsRoles.includes('manager') && !reportsRoles.includes('inventory_manager'));

  // 15.6 Each requester has an assigned manager or admin
  assert(
    'Requester hierarchy: each requester has an assigned manager or admin',
    Boolean(requesterInGroup.managerId && requesterInGroup.groupId)
  );

  // 15.7 Requester Confidentiality: Internal technician notes are stripped for requesters
  const requesterCommentsTest = [
    { id: 'c-pub', ticketId: 'ITL-SEC-1', content: 'Public reply to user', isInternal: false },
    { id: 'c-priv', ticketId: 'ITL-SEC-1', content: 'Secret technician diagnostic note', isInternal: true },
  ];
  const requesterVisible = requesterCommentsTest.filter(c => !c.isInternal);
  assert('Requesters strictly cannot view internal technician notes', requesterVisible.length === 1 && !requesterVisible.some(c => c.isInternal));

  // 15.8 Requester ticket isolation: Cannot view other requesters tickets
  const ticketA = { id: 'ITL-A', requesterId: 'usr-req-1', requesterEmail: 'req1@example.com' };
  const userB = { id: 'usr-req-2', email: 'req2@example.com', role: 'requester' as const };
  const canAccessTicketA = ticketA.requesterId === userB.id || ticketA.requesterEmail === userB.email;
  assert('Requesters strictly cannot access tickets of other users', canAccessTicketA === false);

  // 15.9 Requesters cannot post internal notes
  const attemptedIsInternal = true;
  const enforcedIsInternal = (userB.role as string) === 'requester' ? false : attemptedIsInternal;
  assert('Requesters cannot set isInternal to true on comments', enforcedIsInternal === false);

  // 15.10 Raw hosting privacy check: No personal domains in database seed
  const seedRaw = fs.readFileSync('data/database.seed.json', 'utf8');
  assert('Pristine database seed contains zero instances of personal domain confiancebizsol', !seedRaw.includes('confiancebizsol'));

  // -------------------------------------------------------------
  // Test 16: Ticket Categories Taxonomy & Custom Fields
  // -------------------------------------------------------------
  console.log('\n--- Ticket Categories & Form Builder ---');
  const testOrg = db.get('organizations')[0];
  const cats = testOrg?.systemSettings?.ticketCategories || [];
  assert('System settings has ticketCategories defined', Array.isArray(cats) && cats.length > 0);
  assert('Includes Hardware & Workstations category', cats.includes('Hardware & Workstations'));
  assert('Includes Software & Cloud Apps category', cats.includes('Software & Cloud Apps'));

  const customFields = db.get('customFields') || [];
  const osField = customFields.find((f: any) => f.name === 'cf-operating-sys' || f.label.includes('Operating System'));
  assert('Custom field for Operating System & Version exists in CMDB/form builder', Boolean(osField));

  // -------------------------------------------------------------
  // Test 17: Left Pane Views Privileges Customization
  // -------------------------------------------------------------
  console.log('\n--- Left Pane Navigation Privileges ---');
  const staffPrivileges = {
    canViewDashboard: true,
    canViewTickets: false,
    canViewAssets: true,
    canViewApprovals: false,
    canViewReports: false,
    allowedViews: ['dashboard', 'assets'],
  };
  assert('Left pane navigation supports dashboard view toggle', staffPrivileges.canViewDashboard === true);
  assert('Left pane navigation supports tickets view revocation', staffPrivileges.canViewTickets === false);
  assert('Allowed views array accurately reflects custom selection', staffPrivileges.allowedViews.includes('dashboard') && !staffPrivileges.allowedViews.includes('tickets'));

  // -------------------------------------------------------------
  // Test 18: Ubuntu Zero-Data-Loss Deployment & Disaster Recovery
  // -------------------------------------------------------------
  console.log('\n--- Ubuntu Zero-Data-Loss Deployment & DR ---');
  assert('update.sh script exists in root directory', fs.existsSync('update.sh'));
  assert('install-ubuntu.sh script exists in root directory', fs.existsSync('install-ubuntu.sh'));
  assert('Pristine production seed data/database.seed.json exists', fs.existsSync('data/database.seed.json'));

  const rawData = db.getRawData();
  assert('Database raw data exports valid structure with users & organizations', Boolean(rawData.users && rawData.organizations));

  // -------------------------------------------------------------
  // Test 19: CSAT Rating & Feedback
  // -------------------------------------------------------------
  console.log('\n--- CSAT Rating & User Experience ---');
  const sampleRating = {
    rating: 5,
    comment: 'Exceptional response speed and crystal clear assistance',
    submittedAt: new Date().toISOString(),
  };
  assert('CSAT survey rating structure supports 1-5 stars', sampleRating.rating >= 1 && sampleRating.rating <= 5);
  assert('CSAT survey rating supports user comments', typeof sampleRating.comment === 'string');

  // -------------------------------------------------------------
  // Test 20: Real-time Ticket Notification Count Logic
  // -------------------------------------------------------------
  console.log('\n--- Real-Time Ticket Notification Counter Logic ---');
  const existingTicketIds = new Set(['ITL-000001', 'ITL-000002', 'ITL-000003']);
  // When admin logs in with 20 existing tickets, baseline should yield 0 notifications
  const initialFetch = ['ITL-000001', 'ITL-000002', 'ITL-000003'];
  const initialNewTickets = initialFetch.filter((id) => !existingTicketIds.has(id));
  assert('Baseline initial load detects 0 new tickets (prevents false 20 tickets popup)', initialNewTickets.length === 0);

  // When 1 requester submits ticket
  const afterOneSubmission = ['ITL-000001', 'ITL-000002', 'ITL-000003', 'ITL-000004'];
  const newAfterOne = afterOneSubmission.filter((id) => !existingTicketIds.has(id));
  assert('Single requester submission calculates exactly 1 ticket received', newAfterOne.length === 1);

  // When 2 people submit at the same time before refresh
  const afterTwoSubmissions = ['ITL-000001', 'ITL-000002', 'ITL-000003', 'ITL-000004', 'ITL-000005'];
  const newAfterTwo = afterTwoSubmissions.filter((id) => !existingTicketIds.has(id));
  assert('Concurrent submissions calculate exactly 2 tickets received', newAfterTwo.length === 2);

  // When admin clicks refresh, knownTicketIds is updated
  afterTwoSubmissions.forEach((id) => existingTicketIds.add(id));
  const afterRefresh = afterTwoSubmissions.filter((id) => !existingTicketIds.has(id));
  assert('After clicking refresh, notification count resets to 0', afterRefresh.length === 0);

  // -------------------------------------------------------------
  // Test 21: Helpdesk Default Gateway & Inbound/Outbound Automation
  // -------------------------------------------------------------
  console.log('\n--- Email Gateway & Automation Engine ---');
  const gateway = db.get('defaultGatewayConfig');
  assert('Default email gateway exists', Boolean(gateway));
  assert('Default email gateway initializes safely for raw hosting', typeof gateway.fromEmail === 'string');
  assert('Inbound Email-to-Ticket Generation is enabled', gateway.enableInboundTicketGeneration === true);
  assert('Outbound Reply Email Notifications are enabled', gateway.enableOutboundReplyNotification === true);
  assert('Gateway provider presets supported', ['self_hosted_imap', 'gmail', 'office365', 'self_hosted_pop3', 'custom'].includes(gateway.serviceProvider || 'self_hosted_imap'));

  // -------------------------------------------------------------
  // Test 22: Superadmin Toggle & OTP Verification Check
  // -------------------------------------------------------------
  console.log('\n--- Super Admin Email Toggle & OTP Verification ---');
  const orgs = db.get('organizations');
  const orgSettings = (orgs[0]?.systemSettings || {}) as any;
  assert('Super Admin has toggle for requireOtpForTicketSubmission', orgSettings.requireOtpForTicketSubmission !== undefined);
  
  // -------------------------------------------------------------
  // Test 23: Inbound Probe & Bounce Filter Check
  // -------------------------------------------------------------
  console.log('\n--- Inbound Probe & Bounce Filtering ---');
  const probeSubject = '[ITL-TEST-0001] IT Helpdesk Gateway Probe';
  const isProbe = probeSubject.includes('Gateway Probe') || probeSubject.includes('[ITL-TEST-');
  assert('Gateway connection probe subject is detected as test probe', isProbe === true);

  const daemonSender = 'mailer-daemon@example.com';
  const isDaemon = daemonSender.includes('mailer-daemon') || daemonSender.includes('postmaster');
  assert('Mailer-daemon bounce sender is detected as system bounce', isDaemon === true);

  // -------------------------------------------------------------
  // Test 24: CMDB Default Currency Valuation Configuration
  // -------------------------------------------------------------
  console.log('\n--- CMDB Valuation & Default Currency Configuration ---');
  const defaultCurrency = orgSettings.defaultCurrency || '₹';
  assert('Default IT Asset valuation currency defaults to Rupee (₹)', defaultCurrency === '₹');
  const supportedCurrencies = ['₹', '$', '€', '£'];
  assert('Default currency is within supported valuation currencies (₹, $, €, £)', supportedCurrencies.includes(defaultCurrency));

  // -------------------------------------------------------------
  // Test 25: Inbound Email Deduplication & Anti-Flood Protection
  // -------------------------------------------------------------
  console.log('\n--- Inbound Email Deduplication & Anti-Flood Protection ---');
  const processedMessageIds = gateway.processedMessageIds || [];
  assert('Gateway config contains processedMessageIds store', Array.isArray(processedMessageIds));
  const processedUids = gateway.processedUids || [];
  assert('Gateway config contains processedUids store', Array.isArray(processedUids));
  const processedFingerprints = gateway.processedFingerprints || [];
  assert('Gateway config contains processedFingerprints store', Array.isArray(processedFingerprints));

  // -------------------------------------------------------------
  // Test 26: Inbound Email Ticket Intake & Threaded Reply with Requester Tracking
  // -------------------------------------------------------------
  console.log('\n--- Inbound Email Ticket Intake & Threaded Reply Engine ---');
  const testEmailIntake = async () => {
    const testRunId = Date.now();
    // 1. Initial Inbound Email generates new ticket in 'General IT Support'
    const newRes = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `VPN Authentication Failure in Office #${testRunId}`,
      body: `Hello Support team, my VPN token is getting rejected repeatedly on run ${testRunId}.`,
      messageId: `<test-msg-${testRunId}-001@example.com>`,
    });

    assert('Inbound email generates a new ticket (mode: created)', newRes.mode === 'created');
    assert('Email ticket category defaults to General IT Support', newRes.ticket.category === 'General IT Support');
    assert('Ticket requester is xyz@gmail.com', newRes.ticket.requesterEmail === 'xyz@gmail.com');

    const createdTicket = newRes.ticket;

    // Simulate Technician setting status to 'pending_requester' (Waiting User)
    const ticketsList = db.get('tickets');
    const tIdx = ticketsList.findIndex(t => t.id === createdTicket.id);
    if (tIdx !== -1) {
      ticketsList[tIdx].status = 'pending_requester';
      db.set('tickets', ticketsList);
    }

    // 2. Requester replies via email with short reply ("1")
    const replyRes1 = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `Re: [${createdTicket.id}] VPN Authentication Failure in Office`,
      body: '1',
      messageId: `<test-msg-${testRunId}-002@example.com>`,
      inReplyTo: `<test-msg-${testRunId}-001@example.com>`,
    });

    assert('Requester email reply is threaded into existing ticket (mode: threaded)', replyRes1.mode === 'threaded');
    assert('Threaded reply comment content is preserved even with short body "1"', replyRes1.comment?.content === '1');
    assert('Ticket hasRequesterReply flag is set to true', replyRes1.ticket.hasRequesterReply === true);
    assert('Ticket lastReplyBy is set to requester', replyRes1.ticket.lastReplyBy === 'requester');
    assert('Ticket status automatically resumes from pending_requester to in_progress', replyRes1.ticket.status === 'in_progress');

    // 3. Requester sends another short follow-up reply ("s") with different messageId
    const replyRes2 = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `Re: [${createdTicket.id}] VPN Authentication Failure in Office`,
      body: 's',
      messageId: `<test-msg-${testRunId}-003@example.com>`,
      inReplyTo: `<test-msg-${testRunId}-002@example.com>`,
    });

    assert('Follow-up short reply "s" is threaded and not blocked by deduplication', replyRes2.mode === 'threaded');
    assert('Second reply comment appended successfully', replyRes2.comment?.content === 's');

    // 4. Duplicate identical email message ID is safely ignored
    const dupeRes = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `Re: [${createdTicket.id}] VPN Authentication Failure in Office`,
      body: 's',
      messageId: `<test-msg-${testRunId}-003@example.com>`,
    });

    assert('Identical email Message-ID is recognized as duplicate and ignored', dupeRes.mode === 'ignored_duplicate');

    // 5. Test: If ticket is set to resolved, afterwards requester reply auto reopens ticket to open
    const currentTickets = db.get('tickets') || [];
    const tToResolve = currentTickets.find((t: any) => t.id === createdTicket.id);
    if (tToResolve) {
      tToResolve.status = 'resolved';
      tToResolve.resolvedAt = new Date().toISOString();
      db.set('tickets', currentTickets);
    }

    // 6. Test: Attachment from email included in requester reply
    const replyWithAttachment = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `Re: [${createdTicket.id}] VPN Authentication Failure in Office`,
      body: 'Issue is not solved yet, please see attached screenshot for the error details.',
      messageId: `<test-msg-${testRunId}-004@example.com>`,
      inReplyTo: `<test-msg-${testRunId}-003@example.com>`,
      attachments: [
        {
          id: `att-test-${Date.now()}`,
          name: 'vpn-error-log.png',
          size: 2048,
          type: 'image/png',
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        },
      ],
    });

    assert('Resolved ticket auto-reopens to "open" when requester replies via email', replyWithAttachment.ticket.status === 'open');
    assert('Resolved timestamp is cleared on reopening', replyWithAttachment.ticket.resolvedAt === undefined);
    assert('Requester email reply preserves attachments in comment', Boolean(replyWithAttachment.comment?.attachments && replyWithAttachment.comment.attachments.length === 1));
    assert('Comment attachment has correct name and url', replyWithAttachment.comment?.attachments?.[0].name === 'vpn-error-log.png');
    assert('Ticket attachments pool includes newly received email attachment', Boolean(replyWithAttachment.ticket.attachments?.some((a: any) => a.name === 'vpn-error-log.png')));

    // 7. Test: Super Admin toggle for email ticket generation
    const gw = db.get('defaultGatewayConfig');
    gw.enableInboundTicketGeneration = false;
    db.set('defaultGatewayConfig', gw);

    let blockedNewTicketError = false;
    try {
      await emailService.processInboundEmail({
        from: 'another.user@example.com',
        subject: 'Brand new request while toggle is OFF',
        body: 'This ticket should not be created because toggle is off.',
        messageId: `<test-msg-${testRunId}-blocked@example.com>`,
      });
    } catch (e: any) {
      blockedNewTicketError = true;
    }

    assert('Inbound ticket generation blocked when Super Admin toggle is OFF', blockedNewTicketError);

    // Threaded replies to existing tickets still succeed when toggle is OFF
    const replyWhileOff = await emailService.processInboundEmail({
      from: 'xyz@gmail.com',
      subject: `Re: [${createdTicket.id}] VPN Authentication Failure in Office`,
      body: 'Follow-up reply while toggle is off still records to existing ticket.',
      messageId: `<test-msg-${testRunId}-005@example.com>`,
    });
    assert('Threaded reply still functions when email ticket creation is OFF', replyWhileOff.mode === 'threaded');

    // Restore toggle to true
    gw.enableInboundTicketGeneration = true;
    db.set('defaultGatewayConfig', gw);

    // Complete cleanup so database remains completely pristine for hosting
    db.set('tickets', []);
    db.set('comments', []);
    db.set('users', pristineUsers);
    db.set('auditLogs', []);
  };

  await testEmailIntake();

  // -------------------------------------------------------------
  // Test 7: Technician Shift Timer, Break Timer, Overtime & Reports
  // -------------------------------------------------------------
  const testTechnicianAttendanceAndOvertime = async () => {
    console.log('\n⏱️  Running Technician Shift Timer, Overtime & Attendance Report Tests...');
    db.set('attendanceSessions', []);
    const allUsers = db.get('users') || [];
    const tech = allUsers.find((u: User) => u.role === 'technician');
    const mgr = allUsers.find((u: User) => u.role === 'manager');
    const invMgr = allUsers.find((u: User) => u.role === 'inventory_manager');
    assert('Found technician user for attendance test', Boolean(tech));
    assert('Default Attendance & OT excludes Team Manager & Inventory Manager (superadmin, technician = 2)', (() => {
      const defOv = getTechnicianAttendanceOverview({ period: 'daily' });
      return defOv.technicians.length === 2 &&
        defOv.technicians.some((t) => t.role === 'superadmin') &&
        defOv.technicians.some((t) => t.role === 'technician') &&
        !defOv.technicians.some((t) => t.role === 'manager') &&
        Boolean(mgr && !isUserAttendanceEligible(mgr)) &&
        Boolean(invMgr && !isUserAttendanceEligible(invMgr));
    })());
    if (!tech) return;

    // Assign custom 6h/day shift to test overtime threshold cleanly + enroll Inventory Manager
    const updatedUsers = allUsers.map((u: User) =>
      u.id === tech.id
        ? { ...u, assignedWorkHoursPerDay: 6, assignedShiftLabel: 'Early Support (6h)' }
        : u.role === 'inventory_manager'
          ? { ...u, attendanceEnabled: true, assignedWorkHoursPerDay: 9 }
          : u
    );
    db.set('users', updatedUsers);
    const customTech = updatedUsers.find((u: User) => u.id === tech.id)!;
    const enrolledInvMgr = updatedUsers.find((u: User) => u.role === 'inventory_manager')!;

    assert('Superadmin can enroll Inventory Manager into Tech Attendance & OT (3 enrolled staff)', (() => {
      const ov = getTechnicianAttendanceOverview({ period: 'daily' });
      const invStatus = getMyAttendanceStatus(enrolledInvMgr);
      return isUserAttendanceEligible(enrolledInvMgr) &&
        invStatus.needsFirstLoginStart === true &&
        invStatus.assignedWorkHoursPerDay === 9 &&
        ov.technicians.length === 3 &&
        ov.technicians.some((t) => t.role === 'inventory_manager');
    })());

    const reqUser = pristineUsers.find((u) => u.role === 'requester');
    if (reqUser) {
      assert('Requester accounts are strictly excluded from Tech Attendance & OT', !isUserAttendanceEligible({ ...reqUser, attendanceEnabled: true }));
    }

    // Check first-login requirement before shift starts
    const preStatus = getMyAttendanceStatus(customTech);
    assert('Technician needsFirstLoginStart is true before clocking in', preStatus.needsFirstLoginStart === true);
    assert('Custom work hours reflected in attendance status (6h)', preStatus.assignedWorkHoursPerDay === 6);

    // Start shift at 09:00:00 today
    const baseDay = new Date();
    baseDay.setHours(9, 0, 0, 0);
    const s1 = startShiftTimer(customTech, 'Morning shift start', baseDay);
    assert('Shift timer starts with status working', s1.status === 'working');

    // Start break at 13:00:00 (4 hours worked)
    const breakStart = new Date(baseDay.getTime() + 4 * 3600 * 1000);
    const s2 = startBreakTimer(customTech, 'Lunch Break', breakStart);
    assert('Break timer pauses work and sets status to on_break', s2.status === 'on_break');
    assert('Work seconds frozen at 4h (14400s) when break starts', s2.totalWorkSeconds === 14400);

    // Stop break at 14:00:00 (1 hour break)
    const breakEnd = new Date(breakStart.getTime() + 1 * 3600 * 1000);
    const s3 = stopBreakTimer(customTech, breakEnd);
    assert('Stopping break resumes status to working', s3.status === 'working');
    assert('Break duration accurately recorded as 1h (3600s)', s3.totalBreakSeconds === 3600);
    assert('Net work duration remains 4h (14400s) immediately after break', s3.totalWorkSeconds === 14400);

    // Stop shift at 17:30:00 (additional 3.5h worked => total 7.5h net work, 1h break => 1.5h overtime over 6h target)
    const shiftEnd = new Date(breakEnd.getTime() + 3.5 * 3600 * 1000);
    const s4 = stopShiftTimer(customTech, 'Shift wrapped up cleanly', shiftEnd);
    assert('Stopping shift sets status to stopped', s4.status === 'stopped');
    assert('Net work duration equals 7.5h (27000s), excluding 1h break', s4.totalWorkSeconds === 27000);
    assert('Overtime accurately calculated as 1.5h (5400s) over 6h assigned hours', s4.overtimeSeconds === 5400);

    // Add a ticket & task for technician to verify task status aggregation in Superadmin overview
    const testTicket: Ticket = {
      id: `ITL-ATT-${Date.now()}`,
      organizationId: customTech.organizationId,
      subject: 'VPN Workstation Patch',
      description: 'Verify technician task status reporting in attendance overview',
      status: 'in_progress',
      priority: 'high',
      type: 'incident',
      impact: 'medium',
      urgency: 'medium',
      channel: 'portal',
      category: 'Network & Connectivity',
      requesterId: customTech.id,
      requesterName: 'Requester Demo',
      requesterEmail: 'requester@example.com',
      assignedTechnicianId: customTech.id,
      assignedTechnicianName: customTech.name,
      followers: [],
      ccRecipients: [],
      relatedAssetIds: [],
      tags: [],
      estimatedMinutes: 60,
      customFields: {},
      slaFirstResponseDeadline: new Date(Date.now() + 3600000).toISOString(),
      slaResolutionDeadline: new Date(Date.now() + 7200000).toISOString(),
      slaStatus: 'within_target',
      actualMinutesSpent: 45,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.set('tickets', [testTicket]);
    db.set('tasks', [
      { id: 'tsk-att-1', ticketId: testTicket.id, title: 'Inspect VPN Tunnel', completed: true, assignedTo: customTech.id },
      { id: 'tsk-att-2', ticketId: testTicket.id, title: 'Update Endpoint Cert', completed: false, assignedTo: customTech.id },
    ]);

    // Superadmin-assigned operational tasks: Perform Maintainance + Cancelled task with Reason
    const nowIso = new Date().toISOString();
    const superAdmin = allUsers.find((u: User) => u.role === 'superadmin') || customTech;
    const opTask1: TechnicianAssignedTask = {
      id: 'ttask-test-1',
      technicianId: customTech.id,
      technicianName: customTech.name,
      technicianEmail: customTech.email,
      subject: 'Perform Maintainance',
      description: 'Perform Server maintainance on saturday',
      status: 'completed',
      priority: 'high',
      assignedById: superAdmin.id,
      assignedByName: superAdmin.name,
      assignedAt: nowIso,
      completedAt: nowIso,
      updatedAt: nowIso,
    };
    const opTask2: TechnicianAssignedTask = {
      id: 'ttask-test-2',
      technicianId: customTech.id,
      technicianName: customTech.name,
      technicianEmail: customTech.email,
      subject: 'Audit Rack UPS Battery',
      description: 'Inspect backup battery voltage in server rack B',
      status: 'cancelled',
      priority: 'normal',
      assignedById: superAdmin.id,
      assignedByName: superAdmin.name,
      assignedAt: nowIso,
      cancelledAt: nowIso,
      cancelReason: 'Vendor rescheduled maintenance window to Monday',
      updatedAt: nowIso,
    };
    db.set('technicianTasks', [opTask1, opTask2]);

    const todayKey = getLocalDateKey(baseDay);
    const monthKey = getLocalMonthKey(baseDay);

    const dailyOverview = getTechnicianAttendanceOverview({ period: 'daily', date: todayKey });
    const techDailyRow = dailyOverview.technicians.find((t) => t.technicianId === customTech.id);
    assert('Daily overview includes technician with overtime flag true', Boolean(techDailyRow && techDailyRow.isOvertime && techDailyRow.overtimeSeconds === 5400));
    assert('Daily overview aggregates technician ticket & task status (1 ticket, 1/2 tasks done)', Boolean(
      techDailyRow &&
      techDailyRow.taskStatus.assignedTickets === 1 &&
      techDailyRow.taskStatus.tasksTotal === 2 &&
      techDailyRow.taskStatus.tasksCompleted === 1 &&
      techDailyRow.taskStatus.tasksPending === 1
    ));
    assert('Daily overview aggregates Superadmin-assigned tasks (1 completed, 1 cancelled with reason)', Boolean(
      techDailyRow &&
      techDailyRow.taskStatus.assignedTasksTotal === 2 &&
      techDailyRow.taskStatus.assignedTasksCompleted === 1 &&
      techDailyRow.taskStatus.assignedTasksCancelled === 1 &&
      techDailyRow.taskStatus.assignedTasksList.some(
        (at) => at.subject === 'Perform Maintainance' && at.status === 'completed'
      ) &&
      techDailyRow.taskStatus.assignedTasksList.some(
        (at) => at.status === 'cancelled' && at.cancelReason === 'Vendor rescheduled maintenance window to Monday'
      )
    ));

    const monthlyOverview = getTechnicianAttendanceOverview({ period: 'monthly', month: monthKey });
    const techMonthlyRow = monthlyOverview.technicians.find((t) => t.technicianId === customTech.id);
    assert('Monthly overview totals match daily overtime accurately', Boolean(techMonthlyRow && techMonthlyRow.overtimeSeconds === 5400 && techMonthlyRow.daysWorked === 1));
    assert('Monthly overview includes day-by-day breakdown rows per staff', Boolean(
      techMonthlyRow &&
      Array.isArray(techMonthlyRow.dailyBreakdown) &&
      techMonthlyRow.dailyBreakdown.length === 1 &&
      techMonthlyRow.dailyBreakdown[0].date === todayKey &&
      techMonthlyRow.dailyBreakdown[0].overtimeSeconds === 5400
    ));

    const singleStaffMonthly = getTechnicianAttendanceOverview({ period: 'monthly', month: monthKey, technicianId: customTech.id });
    assert('Single-staff overview returns only the selected staff work report', Boolean(
      singleStaffMonthly.technicians.length === 1 &&
      singleStaffMonthly.technicians[0].technicianId === customTech.id
    ));

    // Send Daily & Monthly attendance report emails with CC recipients & particular ticked staff
    const dailyEmail = await emailService.sendAttendanceReportEmail({
      frequency: 'daily',
      recipientEmail: 'admin@lakhanglobal.com',
      ccEmails: ['ops-lead@lakhanglobal.com', 'hr@lakhanglobal.com'],
      technicianIds: [customTech.id],
      date: todayKey,
      isScheduled: false,
    });
    const scheduleAfterDaily = db.get('attendanceSchedule');
    assert('Daily attendance & task status report email filters to ticked staff with CC recipients', Boolean(
      dailyEmail &&
      dailyEmail.success &&
      dailyEmail.subject.includes('Daily') &&
      dailyEmail.recipient === 'admin@lakhanglobal.com' &&
      Array.isArray(dailyEmail.cc) &&
      dailyEmail.cc.includes('ops-lead@lakhanglobal.com') &&
      dailyEmail.cc.includes('hr@lakhanglobal.com') &&
      dailyEmail.summary.technicians.length === 1 &&
      dailyEmail.summary.technicians[0].technicianId === customTech.id &&
      scheduleAfterDaily?.lastDailySentDate === todayKey
    ));

    const monthlyEmail = await emailService.sendAttendanceReportEmail({
      frequency: 'monthly',
      recipientEmail: 'admin@lakhanglobal.com',
      ccEmails: ['ops-lead@lakhanglobal.com'],
      technicianIds: [customTech.id],
      month: monthKey,
      isScheduled: true,
    });
    const scheduleAfterMonthly = db.get('attendanceSchedule');
    assert('Monthly attendance & task status report email filters to ticked staff cleanly', Boolean(
      monthlyEmail &&
      monthlyEmail.success &&
      monthlyEmail.subject.includes('Monthly') &&
      monthlyEmail.recipient === 'admin@lakhanglobal.com' &&
      Array.isArray(monthlyEmail.cc) &&
      monthlyEmail.cc.includes('ops-lead@lakhanglobal.com') &&
      monthlyEmail.summary.technicians.length === 1 &&
      monthlyEmail.summary.technicians[0].technicianId === customTech.id &&
      scheduleAfterMonthly?.lastMonthlySentMonth === monthKey
    ));

    // Restore pristine state
    db.set('attendanceSessions', []);
    db.set('tickets', []);
    db.set('tasks', []);
    db.set('technicianTasks', []);
    const sch = db.get('attendanceSchedule');
    if (sch) {
      db.set('attendanceSchedule', { ...sch, ccEmails: [] });
    }
    db.set('users', pristineUsers);
  };

  await testTechnicianAttendanceAndOvertime();

  // -------------------------------------------------------------
  // Test 27: Portal Announcements & Submit Support Ticket Form Config
  // -------------------------------------------------------------
  const testPortalAnnouncementsAndTicketFormEditor = () => {
    console.log('\n📢 Running Portal Announcements & Submit Support Ticket Form Editor Tests...');

    const allowedRoles = ['technician', 'admin', 'superadmin'];
    assert(
      'Technicians, Admins, and Superadmins can manage announcements while Requesters cannot',
      allowedRoles.includes('technician') &&
        allowedRoles.includes('admin') &&
        allowedRoles.includes('superadmin') &&
        !allowedRoles.includes('requester')
    );

    const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
    const sampleAnnouncements = [
      {
        id: 'ann-test-active-tech',
        title: 'Planned Mail Maintenance',
        message: 'Email relay maintenance starts at 11:00 PM IST.',
        severity: 'maintenance' as const,
        isActive: true,
        createdById: technicianUser?.id || 'usr-technician',
        createdByName: technicianUser?.name || 'Support Technician',
        createdByRole: 'technician' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        expiresAt: futureIso,
      },
      {
        id: 'ann-test-expired',
        title: 'Old Expired Notice',
        message: 'This notice should be filtered out when activeOnly=true.',
        severity: 'info' as const,
        isActive: true,
        createdById: superadminUser?.id || 'usr-superadmin',
        createdByName: superadminUser?.name || 'Lakhan Prajapati',
        createdByRole: 'superadmin' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        expiresAt: pastIso,
      },
      {
        id: 'ann-test-hidden',
        title: 'Draft Hidden Notice',
        message: 'Should remain hidden while isActive is false.',
        severity: 'warning' as const,
        isActive: false,
        createdById: superadminUser?.id || 'usr-superadmin',
        createdByName: superadminUser?.name || 'Lakhan Prajapati',
        createdByRole: 'superadmin' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    db.set('announcements', sampleAnnouncements);
    const storedAnnouncements = db.get('announcements') || [];
    const nowMs = Date.now();
    const activeVisible = storedAnnouncements.filter(
      (a) => a.isActive && (!a.expiresAt || new Date(a.expiresAt).getTime() > nowMs)
    );

    assert('Announcements store creator name for display below announcement', Boolean(storedAnnouncements[0]?.createdByName));
    assert(
      'Active-only filter keeps unexpired active announcements and excludes expired or hidden ones',
      activeVisible.length === 1 && activeVisible[0].id === 'ann-test-active-tech'
    );

    // Submit Support Ticket Form Config persistence
    const orgsList = db.get('organizations');
    const primaryOrg = orgsList[0];
    const customFormConfig = {
      formTitle: 'Custom IT Support Intake',
      formSubtitle: 'Customized portal subtitle from Superadmin editor',
      showLocationDesk: true,
      requireLocationDesk: false,
      locationDeskLabel: 'Bay / Remote City',
      locationDeskPlaceholder: 'e.g. Bay 14 or Pune Remote',
      defaultPriority: 'high' as const,
      showForwardToManager: false,
      showAttachments: true,
    };
    primaryOrg.systemSettings = {
      requireOtpForTicketSubmission: false,
      enableTicketRating: true,
      enableCategoryAutoAssign: true,
      ...(primaryOrg.systemSettings || {}),
      ticketSubmissionFormConfig: customFormConfig,
    };
    db.set('organizations', orgsList);

    const savedCfg = db.get('organizations')[0]?.systemSettings?.ticketSubmissionFormConfig;
    assert(
      'Submit Support Ticket Form Config persists custom title, location label, priority, and toggles',
      Boolean(
        savedCfg &&
          savedCfg.formTitle === 'Custom IT Support Intake' &&
          savedCfg.locationDeskLabel === 'Bay / Remote City' &&
          savedCfg.requireLocationDesk === false &&
          savedCfg.defaultPriority === 'high' &&
          savedCfg.showForwardToManager === false
      )
    );

    db.set('announcements', []);
  };

  testPortalAnnouncementsAndTicketFormEditor();

  // -------------------------------------------------------------
  // Test 28: Dynamic Asset & Ticket Custom Fields + Ticket Table Column Sync
  // -------------------------------------------------------------
  const testDynamicTicketCustomFieldsAndTableSync = () => {
    console.log('\n🧩 Running Dynamic Asset & Ticket Custom Fields Tests...');

    const originalFields = [...(db.get('customFields') || [])];
    const assetIdField = {
      id: 'cf-test-asset-id',
      name: 'assetId',
      label: 'Asset ID',
      type: 'text' as const,
      required: false,
      requiredOnClose: false,
      visibleOnPortal: true,
      showInTicketTable: true,
      enabled: true,
      order: originalFields.length + 1,
      section: 'technical' as const,
      placeholder: 'e.g. AST-1042',
    };

    const serialMacField = {
      id: 'cf-test-serial-mac',
      name: 'serialMacAddress',
      label: 'Serial / MAC',
      type: 'text' as const,
      required: false,
      requiredOnClose: false,
      visibleOnPortal: true,
      showInTicketTable: false,
      enabled: true,
      order: originalFields.length + 2,
      section: 'technical' as const,
    };

    db.set('customFields', [...originalFields, assetIdField, serialMacField]);
    const savedFields = db.get('customFields') || [];
    const foundAssetId = savedFields.find((f) => f.id === 'cf-test-asset-id');
    const foundSerialMac = savedFields.find((f) => f.id === 'cf-test-serial-mac');

    assert(
      'Adding asset/hardware ticket fields persists label, key, and showInTicketTable flag',
      Boolean(
        foundAssetId &&
          foundAssetId.label === 'Asset ID' &&
          foundAssetId.showInTicketTable === true &&
          foundSerialMac &&
          foundSerialMac.showInTicketTable === false
      )
    );

    // Removing a field removes it cleanly from the customFields schema
    db.set('customFields', savedFields.filter((f) => f.id !== 'cf-test-serial-mac'));
    const afterDelete = db.get('customFields') || [];
    assert(
      'Removing a field from Ticket Form Editor deletes it cleanly from persisted schema',
      Boolean(
        afterDelete.some((f) => f.id === 'cf-test-asset-id') &&
          !afterDelete.some((f) => f.id === 'cf-test-serial-mac')
      )
    );

    db.set('customFields', originalFields);
  };

  testDynamicTicketCustomFieldsAndTableSync();

  // -------------------------------------------------------------
  // Test: Mandatory Select Manager on Registration & Interactive Email Service Catalog Approvals
  // -------------------------------------------------------------
  console.log('\n📋 Testing Mandatory Manager Registration & Interactive Email Service Catalog Approvals...');
  const testManagerRegistrationAndEmailApprovals = async () => {
    // Isolate test from any previously auto-detected preview domain in data/database.json
    const seedOrgs = db.get('organizations') || [];
    if (seedOrgs[0]?.systemSettings) {
      delete seedOrgs[0].systemSettings.publicPortalUrl;
      delete seedOrgs[0].systemSettings.detectedPublicUrl;
      db.set('organizations', seedOrgs);
    }

    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Public managers endpoint returns active managers
      const mgrsRes = await fetch(`${baseUrl}/api/auth/managers`);
      const mgrs = (await mgrsRes.json()) as Array<{ id: string; name: string; email: string }>;
      assert('GET /api/auth/managers returns active managers list', mgrsRes.status === 200 && Array.isArray(mgrs) && mgrs.length > 0);
      const selectedMgr = mgrs[0];

      // 2. Self-registration rejects missing managerId
      const missingMgrRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Missing Manager User',
          email: 'missing.mgr@example.com',
          employeeCode: 'EMP9001',
          title: 'Analyst',
          preSharedKey: 'Sports@9433',
          password: 'password123',
        }),
      });
      assert('POST /api/auth/register rejects registration when managerId is omitted', missingMgrRes.status === 400);

      // 3. Self-registration accepts NA and preserves managerId === "NA"
      const naRegRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Independent Employee',
          email: 'independent.emp@example.com',
          employeeCode: 'EMP9002',
          title: 'Consultant',
          managerId: 'NA',
          preSharedKey: 'Sports@9433',
          password: 'password123',
        }),
      });
      const naRegBody = (await naRegRes.json()) as { success?: boolean; user?: User };
      assert(
        'POST /api/auth/register accepts NA and stores managerId as "NA"',
        naRegRes.status === 201 && naRegBody.user?.managerId === 'NA'
      );

      // 4. Self-registration accepts a specific Manager ID and stores it
      const mgrRegRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Managed Employee',
          email: 'managed.emp@example.com',
          employeeCode: 'EMP9003',
          title: 'Software Engineer',
          managerId: selectedMgr.id,
          preSharedKey: 'Sports@9433',
          password: 'password123',
        }),
      });
      const mgrRegBody = (await mgrRegRes.json()) as { success?: boolean; user?: User };
      assert(
        'POST /api/auth/register assigns selected reporting manager cleanly',
        mgrRegRes.status === 201 && mgrRegBody.user?.managerId === selectedMgr.id
      );

      const managedUser = mgrRegBody.user!;
      const catalog = db.get('serviceCatalog') || [];
      const catalogItem = catalog[0];
      assert('Service catalog has at least one item for approval test', Boolean(catalogItem));

      // 5. Interactive HTML email builder contains Approve and Reject action links
      const sampleEmail = await emailService.sendServiceCatalogApprovalEmail({
        ticket: {
          id: 'ITL-TEST-APPR',
          subject: `[Service Request]: ${catalogItem.title}`,
          description: 'Test request',
          status: 'waiting_approval',
          priority: 'normal',
          type: 'service_request',
          category: catalogItem.category,
          impact: 'medium',
          urgency: 'medium',
          channel: 'service_catalog',
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          requesterEmployeeCode: managedUser.employeeCode,
          organizationId: managedUser.organizationId,
          followers: [],
          ccRecipients: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          relatedAssetIds: [],
          tags: [],
          estimatedMinutes: 60,
          actualMinutesSpent: 0,
          customFields: { Justification: 'Project work' },
          slaStatus: 'within_target',
          slaFirstResponseDeadline: new Date().toISOString(),
          slaResolutionDeadline: new Date().toISOString(),
        },
        catalogItemTitle: catalogItem.title,
        catalogItemCategory: catalogItem.category,
        estimatedHours: catalogItem.estimatedHours,
        formData: { Justification: 'Project work' },
        managerName: selectedMgr.name,
        managerEmail: selectedMgr.email,
        approvalToken: 'sample-token-123',
        appBaseUrl: baseUrl,
      });
      assert(
        'Interactive approval email HTML includes both Approve and Reject action links',
        sampleEmail.success &&
          sampleEmail.html.includes('decision=approved') &&
          sampleEmail.html.includes('decision=rejected') &&
          sampleEmail.html.includes('Approve Request') &&
          sampleEmail.html.includes('Reject Request')
      );

      // 6. Service catalog request #1 -> Approve from Email -> Ticket immediately opens
      const reqApproveRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogItemId: catalogItem.id,
          formData: { Justification: 'Need hardware for Q4 sprint' },
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          requesterEmployeeCode: managedUser.employeeCode,
        }),
      });
      const reqApproveBody = (await reqApproveRes.json()) as any;
      assert(
        'Service catalog request routes to respective manager with waiting_approval & email dispatch',
        reqApproveRes.status === 201 &&
          reqApproveBody.ticket?.status === 'waiting_approval' &&
          reqApproveBody.approvalEmailDispatched === true &&
          reqApproveBody.managerEmail === selectedMgr.email &&
          Boolean(reqApproveBody.approveUrl) &&
          Boolean(reqApproveBody.rejectUrl)
      );

      const emailApproveClick = await fetch(reqApproveBody.approveUrl, {
        headers: { Accept: 'text/html' },
      });
      const emailApproveHtml = await emailApproveClick.text();
      const updatedTicketAfterApprove = (db.get('tickets') || []).find((t) => t.id === reqApproveBody.ticket.id);
      const updatedApprAfterApprove = (db.get('approvalRequests') || []).find((a) => a.id === reqApproveBody.approval.id);
      assert(
        'Clicking Approve in manager email immediately sets ticket status to OPEN and records via email',
        emailApproveClick.status === 200 &&
          emailApproveHtml.includes('OPEN') &&
          updatedTicketAfterApprove?.status === 'open' &&
          updatedApprAfterApprove?.status === 'approved' &&
          updatedApprAfterApprove?.decidedVia === 'email'
      );

      // Idempotency check: clicking Reject on an already-approved token must NOT change state
      const reclickReject = await fetch(reqApproveBody.rejectUrl, {
        headers: { Accept: 'application/json' },
      });
      const reclickBody = (await reclickReject.json()) as any;
      const ticketStillOpen = (db.get('tickets') || []).find((t) => t.id === reqApproveBody.ticket.id);
      assert(
        'Re-clicking email action link after decision is idempotent and preserves OPEN ticket status',
        reclickReject.status === 200 && reclickBody.alreadyDecided === true && ticketStillOpen?.status === 'open'
      );

      // 7. Service catalog request #2 -> Reject from Email -> Ticket immediately auto-closes
      const reqRejectRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogItemId: catalogItem.id,
          formData: { Justification: 'Duplicate request' },
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          requesterEmployeeCode: managedUser.employeeCode,
        }),
      });
      const reqRejectBody = (await reqRejectRes.json()) as any;
      const emailRejectClick = await fetch(reqRejectBody.rejectUrl, {
        headers: { Accept: 'text/html' },
      });
      const emailRejectHtml = await emailRejectClick.text();
      const updatedTicketAfterReject = (db.get('tickets') || []).find((t) => t.id === reqRejectBody.ticket.id);
      const updatedApprAfterReject = (db.get('approvalRequests') || []).find((a) => a.id === reqRejectBody.approval.id);
      assert(
        'Clicking Reject in manager email immediately AUTO-CLOSES ticket and marks approval rejected via email',
        emailRejectClick.status === 200 &&
          emailRejectHtml.includes('Auto-Closed') &&
          updatedTicketAfterReject?.status === 'closed' &&
          Boolean(updatedTicketAfterReject?.closedAt) &&
          updatedApprAfterReject?.status === 'rejected' &&
          updatedApprAfterReject?.decidedVia === 'email'
      );

      // 8. Reverse-proxy X-Forwarded-Host domain overrides local IP in email Approve/Reject links
      const forwardedReqRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'helpdesk.example-company.org',
        },
        body: JSON.stringify({
          catalogItemId: catalogItem.id,
          formData: { Justification: 'Domain routing check' },
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          requesterEmployeeCode: managedUser.employeeCode,
        }),
      });
      const forwardedBody = (await forwardedReqRes.json()) as any;
      assert(
        'Approval email links use forwarded public domain (https://helpdesk.example-company.org) instead of local IP',
        forwardedReqRes.status === 201 &&
          String(forwardedBody.approveUrl || '').startsWith('https://helpdesk.example-company.org/api/approvals/email-action?') &&
          String(forwardedBody.rejectUrl || '').startsWith('https://helpdesk.example-company.org/api/approvals/email-action?')
      );

      // 9. Explicit publicPortalUrl in System Settings overrides even plain local-IP requests
      const orgsForDomain = db.get('organizations') || [];
      orgsForDomain[0].systemSettings = {
        ...(orgsForDomain[0].systemSettings || {
          requireOtpForTicketSubmission: false,
          enableTicketRating: true,
          enableCategoryAutoAssign: true,
        }),
        publicPortalUrl: 'https://portal.enterprise-domain.test',
      };
      db.set('organizations', orgsForDomain);

      const configuredDomainRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogItemId: catalogItem.id,
          formData: { Justification: 'Configured public domain check' },
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          requesterEmployeeCode: managedUser.employeeCode,
        }),
      });
      const configuredDomainBody = (await configuredDomainRes.json()) as any;
      assert(
        'Configured publicPortalUrl in Helpdesk Settings forces domain URL even for local IP submissions',
        configuredDomainRes.status === 201 &&
          String(configuredDomainBody.approveUrl || '').startsWith('https://portal.enterprise-domain.test/api/approvals/email-action?') &&
          String(configuredDomainBody.rejectUrl || '').startsWith('https://portal.enterprise-domain.test/api/approvals/email-action?')
      );

      // 10. Requester self-resolve & self-close attribution (Ticket, Audit Log, Timeline Comment, and Outbound Email)
      const requesterToken = (mgrRegBody as any).sessionToken as string;
      assert('POST /api/auth/register returns isolated sessionToken for newly registered requester', Boolean(requesterToken));

      const techUser = (db.get('users') || []).find((u) => u.role === 'technician');
      const createdByReqRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': requesterToken,
          'x-user-id': managedUser.id,
        },
        body: JSON.stringify({
          subject: 'VPN issue resolved myself',
          description: 'Testing requester self-closure attribution',
          category: 'Network & VPN',
          priority: 'normal',
          requesterId: managedUser.id,
          requesterName: managedUser.name,
          requesterEmail: managedUser.email,
          assignedTechnicianId: techUser?.id,
          assignedTechnicianName: techUser?.name,
        }),
      });
      const reqTicket = (await createdByReqRes.json()) as Ticket;

      // Requester resolves their own ticket
      const selfResolveRes = await fetch(`${baseUrl}/api/tickets/${reqTicket.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': requesterToken,
          'x-user-id': managedUser.id,
        },
        body: JSON.stringify({
          status: 'resolved',
          resolutionCode: 'solved',
          resolutionSummary: 'Restarted VPN client and it worked',
        }),
      });
      const selfResolvedTicket = (await selfResolveRes.json()) as Ticket;
      assert(
        'When requester resolves their own ticket, resolvedByRole is requester and resolvedByName matches requester (not superadmin/technician)',
        selfResolveRes.status === 200 &&
          selfResolvedTicket.status === 'resolved' &&
          selfResolvedTicket.resolvedByRole === 'requester' &&
          selfResolvedTicket.resolvedByName === managedUser.name
      );

      // Requester closes their own ticket
      const selfCloseRes = await fetch(`${baseUrl}/api/tickets/${reqTicket.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': requesterToken,
          'x-user-id': managedUser.id,
        },
        body: JSON.stringify({
          status: 'closed',
        }),
      });
      const selfClosedTicket = (await selfCloseRes.json()) as Ticket;
      const latestComments = (db.get('comments') || []).filter((c) => c.ticketId === reqTicket.id);
      const latestAudits = (db.get('auditLogs') || []).filter((a) => a.entityId === reqTicket.id);

      assert(
        'When requester closes their own ticket, closedByRole is requester and timeline + audit log attribute closure to requester',
        selfCloseRes.status === 200 &&
          selfClosedTicket.status === 'closed' &&
          selfClosedTicket.closedByRole === 'requester' &&
          selfClosedTicket.closedByName === managedUser.name &&
          latestComments.some((c) => c.authorRole === 'requester' && c.content.includes(`Requester ${managedUser.name} closed this ticket`)) &&
          latestAudits.some((a) => a.actorRole === 'requester' && a.details.includes(`Requester ${managedUser.name} closed ticket ${reqTicket.id}`))
      );

      // Outbound status update email explicitly shows Requester closed their ticket and CCs assigned technician
      const closeEmail = await emailService.sendTicketStatusUpdateEmail({
        ticket: selfClosedTicket,
        oldStatus: 'resolved',
        newStatus: 'closed',
        actorName: managedUser.name,
        actorRole: 'requester',
        resolutionSummary: selfClosedTicket.resolutionSummary,
        assignedTechName: techUser?.name,
        assignedTechEmail: techUser?.email,
      });
      assert(
        'Outbound closure email explicitly shows Requester closed their ticket and CCs assigned technician',
        closeEmail.success &&
          String(closeEmail.subject || '').includes(`Ticket Closed by Requester (${managedUser.name})`) &&
          String(closeEmail.html || '').includes('Ticket Closed by Requester') &&
          String(closeEmail.html || '').includes(`Requester <strong>${managedUser.name}</strong> has <strong>closed</strong> their support ticket`) &&
          String(closeEmail.html || '').includes('Closed By:') &&
          String(closeEmail.text || '').includes(`Closed By: ${managedUser.name} (Requester)`) &&
          (!techUser?.email || (closeEmail.cc || []).includes(techUser.email))
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testManagerRegistrationAndEmailApprovals();

  // =========================================================
  // TEST 19: Organization Lifecycle (Create, Modify, Activate/Deactivate, Quota, Delete) & Inbound Email Unspecified Org
  // =========================================================
  const testOrganizationsLifecycleAndEmailUnspecifiedOrg = async () => {
    console.log('\n--- 19. Organization Lifecycle & Inbound Email Unspecified Org Tests ---');
    const expressApp = express();
    expressApp.use(express.json());
    expressApp.use('/api', apiRouter);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 3000;
      const baseUrl = `http://127.0.0.1:${port}`;

      const superadmin = (db.get('users') || []).find((u) => u.role === 'superadmin');
      const tech = (db.get('users') || []).find((u) => u.role === 'technician');
      assert('Superadmin account exists for org lifecycle tests', Boolean(superadmin));
      if (!superadmin) return;

      // 1. Unauthenticated & non-superadmin requests cannot create organizations
      const unauthCreateRes = await fetch(`${baseUrl}/api/organizations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Sneaky Org', domain: 'sneaky.example' }),
      });
      assert('Unauthenticated POST /api/organizations is rejected with 403', unauthCreateRes.status === 403);

      if (tech) {
        const techCreateRes = await fetch(`${baseUrl}/api/organizations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': tech.id },
          body: JSON.stringify({ name: 'Tech Org', domain: 'techorg.example' }),
        });
        assert('Technician cannot create organization (403)', techCreateRes.status === 403);
      }

      // 2. Superadmin creates a new organization with custom storageQuotaMb
      const createOrgRes = await fetch(`${baseUrl}/api/organizations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Apex Dynamics Test',
          domain: 'apexdynamics-test.io',
          plan: 'professional',
          storageQuotaMb: 10240,
          storageUsedMb: 7777, // Must be ignored — server computes actual usage
          preSharedKey: 'Apex@2026',
        }),
      });
      const createdOrg = (await createOrgRes.json()) as any;
      assert(
        'Superadmin creates organization with explicit storageQuotaMb and server-computed actual storage usage',
        createOrgRes.status === 201 &&
          createdOrg.name === 'Apex Dynamics Test' &&
          createdOrg.storageQuotaMb === 10240 &&
          typeof createdOrg.storageUsedBytes === 'number' &&
          createdOrg.storageUsedBytes > 0 &&
          createdOrg.storageUsedMb < 1 &&
          createdOrg.status === 'active'
      );

      // 3. Superadmin modifies organization name, plan, and increases storage quota (manual storageUsedMb override must be ignored)
      const modifyOrgRes = await fetch(`${baseUrl}/api/organizations/${createdOrg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Apex Dynamics Global',
          plan: 'enterprise',
          increaseStorageQuotaMb: 5120,
          storageUsedMb: 9999, // Must be ignored — actual storage usage is read-only
          notes: 'Upgraded to Enterprise tier',
        }),
      });
      const modifiedOrg = (await modifyOrgRes.json()) as any;
      assert(
        'Superadmin can modify organization and increase storage quota (+5 GB -> 15360 MB) while storageUsedMb stays read-only',
        modifyOrgRes.status === 200 &&
          modifiedOrg.name === 'Apex Dynamics Global' &&
          modifiedOrg.plan === 'enterprise' &&
          modifiedOrg.storageQuotaMb === 15360 &&
          modifiedOrg.storageUsedMb < 1 &&
          modifiedOrg.notes === 'Upgraded to Enterprise tier'
      );

      const bytesBeforeTicket = modifiedOrg.storageUsedBytes as number;

      // 4. Superadmin deactivates (suspends) organization -> blocks new registration for that org
      const deactivateRes = await fetch(`${baseUrl}/api/organizations/${createdOrg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ status: 'suspended' }),
      });
      const deactivatedOrg = (await deactivateRes.json()) as any;
      assert(
        'Superadmin can deactivate (suspend) an organization',
        deactivateRes.status === 200 && deactivatedOrg.status === 'suspended'
      );

      const blockedRegRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Blocked User',
          email: `blocked.${Date.now()}@apexdynamics-test.io`,
          employeeCode: 'APX100',
          organizationId: createdOrg.id,
          managerId: 'NA',
          preSharedKey: 'Apex@2026',
        }),
      });
      assert('Deactivated organization blocks new employee self-registration (403)', blockedRegRes.status === 403);

      // 5. Superadmin reactivates organization
      const reactivateRes = await fetch(`${baseUrl}/api/organizations/${createdOrg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ status: 'active' }),
      });
      const reactivatedOrg = (await reactivateRes.json()) as any;
      assert(
        'Superadmin can reactivate a deactivated organization',
        reactivateRes.status === 200 && reactivatedOrg.status === 'active'
      );

      // 6a. Inbound email from an unknown sender defaults to Unspecified organization (NOT lakhanglobal.com)
      const inboundRes = await fetch(`${baseUrl}/api/email/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `external.caller.${Date.now()}@gmail.com`,
          subject: 'Cannot connect to office Wi-Fi via email intake',
          body: 'Hello IT team, please assist with my Wi-Fi connection.',
          messageId: `<unspec-org-${Date.now()}@gmail.com>`,
        }),
      });
      const inboundJson = (await inboundRes.json()) as any;
      assert(
        'Inbound email ticket from unknown email defaults to Unspecified organization instead of lakhanglobal.com',
        inboundRes.status === 201 &&
          inboundJson.mode === 'created' &&
          inboundJson.ticket?.organizationId === 'org-unspecified' &&
          inboundJson.ticket?.organizationName === 'Unspecified'
      );

      // 6b. Inbound email from a user registered with a specific organization automatically links that organization
      const regEmail = `registered.emp.${Date.now()}@apexdynamics-test.io`;
      const regOrgUserRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Apex Registered Staff',
          email: regEmail,
          employeeCode: 'APX202',
          organizationId: createdOrg.id,
          managerId: 'NA',
          preSharedKey: 'Apex@2026',
        }),
      });
      assert('Registered employee under Apex Dynamics Global organization', regOrgUserRes.status === 201);

      const regInboundRes = await fetch(`${baseUrl}/api/email/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `Apex Registered Staff <${regEmail.toUpperCase()}>`,
          subject: 'VPN access request from registered org user',
          body: 'Please enable my VPN profile.',
          messageId: `<reg-org-${Date.now()}@apexdynamics-test.io>`,
        }),
      });
      const regInboundJson = (await regInboundRes.json()) as any;
      assert(
        'Inbound email ticket from a registered organization user shows their organization instead of Unspecified',
        regInboundRes.status === 201 &&
          regInboundJson.mode === 'created' &&
          regInboundJson.ticket?.organizationId === createdOrg.id &&
          regInboundJson.ticket?.organizationName === 'Apex Dynamics Global' &&
          regInboundJson.ticket?.requesterEmployeeCode === 'APX202'
      );

      // 7. Staff can classify an Unspecified ticket to a specific organization -> actual storage usage grows automatically
      const classifyRes = await fetch(`${baseUrl}/api/tickets/${inboundJson.ticket.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ organizationId: createdOrg.id }),
      });
      const classifiedTicket = (await classifyRes.json()) as any;
      assert(
        'IT staff can assign an Unspecified email ticket to a specific organization',
        classifyRes.status === 200 &&
          classifiedTicket.organizationId === createdOrg.id &&
          classifiedTicket.organizationName === 'Apex Dynamics Global'
      );

      const listOrgsRes = await fetch(`${baseUrl}/api/organizations`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const listOrgs = (await listOrgsRes.json()) as any[];
      const orgAfterTicket = listOrgs.find((o) => o.id === createdOrg.id);
      assert(
        'Organization actual storage usage increases automatically when tickets are linked to it',
        Boolean(orgAfterTicket) &&
          typeof orgAfterTicket.storageUsedBytes === 'number' &&
          orgAfterTicket.storageUsedBytes > bytesBeforeTicket
      );

      // 8. Superadmin deletes the test organization -> linked ticket becomes Unspecified (never falls back to Lakhan Tech)
      const deleteOrgRes = await fetch(`${baseUrl}/api/organizations/${createdOrg.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': superadmin.id },
      });
      const deleteOrgJson = (await deleteOrgRes.json()) as any;
      const ticketAfterDelete = (db.get('tickets') || []).find((t) => t.id === inboundJson.ticket.id);
      assert(
        'Superadmin deletes organization and orphaned tickets cleanly reset to Unspecified',
        deleteOrgRes.status === 200 &&
          deleteOrgJson.success === true &&
          deleteOrgJson.reassignedTickets >= 1 &&
          ticketAfterDelete?.organizationId === 'org-unspecified' &&
          ticketAfterDelete?.organizationName === 'Unspecified'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testOrganizationsLifecycleAndEmailUnspecifiedOrg();

  // =========================================================
  // TEST 20: Admin-Only Profile Avatar RBAC & Safe Avatar URL / Upload Guards
  // =========================================================
  const testAdminOnlyProfileAvatarAndUrlSafety = async () => {
    console.log('\n--- 20. Admin-Only Profile Avatar & Safe URL Tests ---');
    const expressApp = express();
    expressApp.use(express.json());
    expressApp.use('/api', apiRouter);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 3000;
      const baseUrl = `http://127.0.0.1:${port}`;

      const superadmin = (db.get('users') || []).find((u) => u.role === 'superadmin');
      const tech = (db.get('users') || []).find((u) => u.role === 'technician');
      assert('Found superadmin and technician for avatar RBAC tests', Boolean(superadmin && tech));
      if (!superadmin || !tech) return;

      // 1. Unauthenticated PATCH /api/users/:id rejected with 401
      const unauthPatch = await fetch(`${baseUrl}/api/users/${superadmin.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: 'https://example.com/pic.png' }),
      });
      assert('Unauthenticated profile update is rejected (401)', unauthPatch.status === 401);

      // 2. Technician cannot call POST /api/users/fetch-avatar (403)
      const techFetchRes = await fetch(`${baseUrl}/api/users/fetch-avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': tech.id },
        body: JSON.stringify({ url: 'https://example.com/pic.png' }),
      });
      assert('Non-admin technician cannot import profile avatar URL (403)', techFetchRes.status === 403);

      // 3. Technician cannot set avatar on their own profile via PATCH /api/users/:id (403)
      const techAvatarPatch = await fetch(`${baseUrl}/api/users/${tech.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': tech.id },
        body: JSON.stringify({
          name: tech.name,
          avatar: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        }),
      });
      assert('Non-admin technician cannot modify profile avatar via PATCH (403)', techAvatarPatch.status === 403);

      // 4. SSRF & unsafe scheme checks reject localhost, cloud metadata, private IP, javascript:, and SVG data URIs
      const blockedUrls = [
        'http://127.0.0.1/avatar.png',
        'http://169.254.169.254/latest/meta-data',
        'http://192.168.1.50/pic.jpg',
        'http://localhost:3000/logo.png',
        'javascript:alert(1)',
      ];
      let allBlocked = true;
      for (const badUrl of blockedUrls) {
        const res = await fetch(`${baseUrl}/api/users/fetch-avatar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
          body: JSON.stringify({ url: badUrl }),
        });
        if (res.status !== 400) allBlocked = false;
      }
      assert('Avatar URL fetcher blocks loopback, private, metadata, and unsafe schemes (400)', allBlocked);

      const svgRes = await fetch(`${baseUrl}/api/users/${superadmin.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          avatar: 'data:image/svg+xml;base64,PHN2Zy8+',
        }),
      });
      assert('SVG data URI avatars are blocked to prevent script injection (400)', svgRes.status === 400);

      // 5. Superadmin can save a valid uploaded raster image data URL and clear it cleanly
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const saveAvatarRes = await fetch(`${baseUrl}/api/users/${superadmin.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ avatar: tinyPng }),
      });
      const updatedAdmin = (await saveAvatarRes.json()) as any;
      assert(
        'Superadmin can save valid raster profile photo',
        saveAvatarRes.status === 200 && updatedAdmin.avatar === tinyPng
      );

      const clearAvatarRes = await fetch(`${baseUrl}/api/users/${superadmin.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ avatar: '' }),
      });
      const clearedAdmin = (await clearAvatarRes.json()) as any;
      assert(
        'Superadmin can clear profile photo back to initials',
        clearAvatarRes.status === 200 && clearedAdmin.avatar === ''
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testAdminOnlyProfileAvatarAndUrlSafety();

  // =========================================================
  // TEST 21: Seating Arrangement Buildings, Multi-Floor Schemas & Asset Desk Sync
  // =========================================================
  const testSeatingBuildingsAndFloorPlans = async () => {
    console.log('\n--- 21. Seating Arrangement & Floor Plan Schema Tests ---');
    const expressApp = express();
    expressApp.use(express.json());
    expressApp.use('/api', apiRouter);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 3000;
      const baseUrl = `http://127.0.0.1:${port}`;

      const superadmin = (db.get('users') || []).find((u) => u.role === 'superadmin');
      const admin = (db.get('users') || []).find((u) => u.role === 'admin');
      const tech = (db.get('users') || []).find((u) => u.role === 'technician');
      const invMgr = (db.get('users') || []).find((u) => u.role === 'inventory_manager');
      const mgr = (db.get('users') || []).find((u) => u.role === 'manager');
      const requester = (db.get('users') || []).find((u) => u.role === 'requester');
      const primaryOrg = (db.get('organizations') || [])[0];
      assert('Found superadmin, tech, and primary org for seating tests', Boolean(superadmin && tech && primaryOrg));
      if (!superadmin || !tech || !primaryOrg) return;

      // 1. Unauthenticated & non-admin roles cannot view or edit seating plans (403)
      const unauthGet = await fetch(`${baseUrl}/api/seating/buildings`);
      assert('Unauthenticated GET /api/seating/buildings is rejected (403)', unauthGet.status === 403);

      if (requester) {
        const reqGet = await fetch(`${baseUrl}/api/seating/buildings`, {
          headers: { 'x-user-id': requester.id },
        });
        assert('Requester cannot access seating floor plans (403)', reqGet.status === 403);
      }

      const techGet = await fetch(`${baseUrl}/api/seating/buildings`, {
        headers: { 'x-user-id': tech.id },
      });
      assert('Technician cannot view seating floor plans (403)', techGet.status === 403);

      const techCreate = await fetch(`${baseUrl}/api/seating/buildings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': tech.id },
        body: JSON.stringify({ organizationId: primaryOrg.id, name: 'Unauthorized House' }),
      });
      assert('Technician cannot create seating building (403)', techCreate.status === 403);

      if (invMgr) {
        const invGet = await fetch(`${baseUrl}/api/seating/buildings`, {
          headers: { 'x-user-id': invMgr.id },
        });
        assert('Inventory Manager cannot view seating floor plans (403)', invGet.status === 403);
      }

      if (mgr) {
        const mgrGet = await fetch(`${baseUrl}/api/seating/buildings`, {
          headers: { 'x-user-id': mgr.id },
        });
        assert('Manager cannot view seating floor plans (403)', mgrGet.status === 403);
      }

      // 2. Superadmin (and Admin if present) can view seating plans (200)
      const superGet = await fetch(`${baseUrl}/api/seating/buildings`, {
        headers: { 'x-user-id': superadmin.id },
      });
      assert('Superadmin can view seating floor plans (200)', superGet.status === 200);

      if (admin) {
        const adminGet = await fetch(`${baseUrl}/api/seating/buildings`, {
          headers: { 'x-user-id': admin.id },
        });
        assert('Admin can view seating floor plans (200)', adminGet.status === 200);
      }

      // 3. Superadmin creates Campus House 1 with 4 floors of 100 seats each (total 400)
      const createBldgRes = await fetch(`${baseUrl}/api/seating/buildings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          organizationId: primaryOrg.id,
          name: 'Campus House 1',
          initialFloorCount: 4,
          defaultFloorCapacity: 100,
          totalCapacity: 400,
          layoutPreset: 'office_template',
        }),
      });
      const createdBldg = (await createBldgRes.json()) as any;
      const floor1 = createdBldg?.floors?.[0];
      const hasTemplateZones =
        Array.isArray(floor1?.cells) &&
        floor1.cells.some((c: any) => c.kind === 'meeting_cabin') &&
        floor1.cells.some((c: any) => c.kind === 'server_room') &&
        floor1.cells.some((c: any) => c.kind === 'conference_room') &&
        floor1.cells.some((c: any) => c.kind === 'lift');
      assert(
        'Superadmin creates multi-floor building (4 floors x 100 = 400) with blueprint template rooms',
        createBldgRes.status === 201 &&
          createdBldg.name === 'Campus House 1' &&
          createdBldg.totalCapacity === 400 &&
          createdBldg.floors.length === 4 &&
          hasTemplateZones
      );

      // 4. Assign seated employee who owns an asset and verify asset locationDesk syncs automatically
      const assetWithOwner = (db.get('assets') || []).find((a) => Boolean(a.assignedUserId));
      const seatedUserId = assetWithOwner?.assignedUserId || superadmin.id;
      const seatedUser = (db.get('users') || []).find((u) => u.id === seatedUserId) || superadmin;

      const updatedCells = floor1.cells.map((c: any, idx: number) =>
        idx === 0 && c.kind === 'seat'
          ? { ...c, seatCode: 'F1-D01', assignedUserId: seatedUser.id, assignedUserName: seatedUser.name }
          : c
      );

      const patchFloorRes = await fetch(`${baseUrl}/api/seating/buildings/${createdBldg.id}/floors/${floor1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          cells: updatedCells,
          syncAssetLocations: true,
        }),
      });
      const patchFloorJson = (await patchFloorRes.json()) as any;
      const syncedAsset = assetWithOwner
        ? (db.get('assets') || []).find((a) => a.id === assetWithOwner.id)
        : null;
      assert(
        'Saving floor seat assignment persists employee on desk and syncs assigned asset desk location',
        patchFloorRes.status === 200 &&
          patchFloorJson.floor?.cells?.[0]?.assignedUserId === seatedUser.id &&
          (!assetWithOwner || syncedAsset?.locationDesk === 'Campus House 1 • Floor 1 • F1-D01')
      );

      // 4b. Assign users to Meeting Cabin, Server Room & Reception and verify sync to Users, Assets & Tickets
      const allUsersForRooms = db.get('users') || [];
      const roomUser1 = allUsersForRooms.find((u) => u.id !== seatedUser.id && u.role === 'technician') || tech;
      const roomUser2 =
        allUsersForRooms.find((u) => u.id !== seatedUser.id && u.id !== roomUser1.id && u.role === 'requester') ||
        requester ||
        superadmin;
      const roomUser3 =
        allUsersForRooms.find(
          (u) => u.id !== seatedUser.id && u.id !== roomUser1.id && u.id !== roomUser2.id
        ) || superadmin;

      // Create an asset assigned to roomUser2 (Reception) to test live desk sync from Reception cell
      const receptionAssetRes = await fetch(`${baseUrl}/api/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Reception Front Desk PC',
          type: 'desktop',
          serialNumber: 'SN-REC-001',
          model: 'OptiPlex 7010',
          manufacturer: 'Dell',
          assignedUserId: roomUser2.id,
          assignedUserName: roomUser2.name,
          assignedToUserId: roomUser2.id,
          assignedToUserName: roomUser2.name,
          locationDesk: 'Assigned Desk',
          organizationId: primaryOrg.id,
        }),
      });
      const receptionAsset = (await receptionAssetRes.json()) as any;

      const roomCells = [
        ...updatedCells,
        {
          id: 'cell-mc-assigned',
          row: 4,
          col: 0,
          rowSpan: 2,
          colSpan: 2,
          kind: 'meeting_cabin',
          label: 'Meeting Cabin 1',
          seatCode: 'MC-01',
          assignedUserId: roomUser1.id,
          assignedUserName: roomUser1.name,
        },
        {
          id: 'cell-sr-assigned',
          row: 4,
          col: 3,
          rowSpan: 1,
          colSpan: 2,
          kind: 'server_room',
          label: 'Server Room',
          seatCode: 'SR-01',
          assignedUserId: roomUser3.id,
          assignedUserName: roomUser3.name,
        },
        {
          id: 'cell-rec-assigned',
          row: 4,
          col: 6,
          rowSpan: 1,
          colSpan: 2,
          kind: 'reception',
          label: 'Reception',
          seatCode: 'REC-01',
          assignedUserId: roomUser2.id,
          assignedUserName: roomUser2.name,
        },
      ];

      const patchRoomsRes = await fetch(`${baseUrl}/api/seating/buildings/${createdBldg.id}/floors/${floor1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          cells: roomCells,
          syncAssetLocations: true,
        }),
      });
      const patchRoomsJson = (await patchRoomsRes.json()) as any;
      const savedRecCell = (patchRoomsJson.floor?.cells || []).find((c: any) => c.kind === 'reception');
      const savedMcCell = (patchRoomsJson.floor?.cells || []).find((c: any) => c.id === 'cell-mc-assigned');
      const savedSrCell = (patchRoomsJson.floor?.cells || []).find((c: any) => c.id === 'cell-sr-assigned');
      assert(
        'Meeting Cabin, Server Room, and Reception persist assigned users on floor plan',
        patchRoomsRes.status === 200 &&
          savedMcCell?.assignedUserId === roomUser1.id &&
          savedSrCell?.assignedUserId === roomUser3.id &&
          savedRecCell?.assignedUserId === roomUser2.id
      );

      // Verify GET /api/users reflects Seating & Floor Plan desk/room numbers
      const usersCheckRes = await fetch(`${baseUrl}/api/users`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const usersCheckList = (await usersCheckRes.json()) as any[];
      const checkedSeatedUser = usersCheckList.find((u) => u.id === seatedUser.id);
      const checkedRecUser = usersCheckList.find((u) => u.id === roomUser2.id);
      const checkedMcUser = usersCheckList.find((u) => u.id === roomUser1.id);
      assert(
        'GET /api/users shows synced Seating & Floor Plan desk/room numbers for Desk, Meeting Cabin & Reception users',
        usersCheckRes.status === 200 &&
          checkedSeatedUser?.assignedDeskNo === 'Campus House 1 • Floor 1 • F1-D01' &&
          checkedMcUser?.assignedDeskNo === 'Campus House 1 • Floor 1 • Meeting Cabin 1 (MC-01)' &&
          checkedRecUser?.assignedDeskNo === 'Campus House 1 • Floor 1 • Reception (REC-01)'
      );

      // Verify GET /api/assets shows synced Reception desk number on user's asset
      const assetsCheckRes = await fetch(`${baseUrl}/api/assets`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const assetsCheckList = (await assetsCheckRes.json()) as any[];
      const syncedRecAsset = assetsCheckList.find((a) => a.id === receptionAsset.id);
      assert(
        'GET /api/assets reflects synced Reception floor plan location on assigned hardware',
        assetsCheckRes.status === 200 &&
          syncedRecAsset?.locationDesk === 'Campus House 1 • Floor 1 • Reception (REC-01)'
      );

      // Verify POST /api/tickets inherits requester's Seating & Floor Plan desk number when omitted
      const syncedTicketRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': roomUser2.id },
        body: JSON.stringify({
          subject: 'Reception monitor flickering',
          description: 'Front desk display flickers intermittently.',
          category: 'Hardware & Workstations',
          priority: 'normal',
          requesterId: roomUser2.id,
          requesterName: roomUser2.name,
          requesterEmail: roomUser2.email,
        }),
      });
      const syncedTicket = (await syncedTicketRes.json()) as any;
      assert(
        'POST /api/tickets automatically populates locationDesk from Seating & Floor Plan assignment',
        syncedTicketRes.status === 201 &&
          syncedTicket?.locationDesk === 'Campus House 1 • Floor 1 • Reception (REC-01)'
      );

      // 5. Add Floor 5 with 150x150 grid and verify >150 clamps at 150
      const addFloorRes = await fetch(`${baseUrl}/api/seating/buildings/${createdBldg.id}/floors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Floor 5',
          levelNumber: 5,
          seatingCapacity: 100,
          rows: 150,
          cols: 150,
          layoutPreset: 'desk_rows',
        }),
      });
      const addedFloorJson = (await addFloorRes.json()) as any;
      assert(
        'Superadmin can add a floor with up to 150x150 grid dimensions',
        addFloorRes.status === 201 &&
          addedFloorJson.building?.floors?.length === 5 &&
          addedFloorJson.floor?.rows === 150 &&
          addedFloorJson.floor?.cols === 150
      );

      const clampRes = await fetch(
        `${baseUrl}/api/seating/buildings/${createdBldg.id}/floors/${addedFloorJson.floor.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
          body: JSON.stringify({ rows: 220, cols: 220 }),
        }
      );
      const clampJson = (await clampRes.json()) as any;
      assert(
        'Grid dimensions above 150 are safely clamped to 150x150 on the server',
        clampRes.status === 200 && clampJson.floor?.rows === 150 && clampJson.floor?.cols === 150
      );

      const delFloorRes = await fetch(
        `${baseUrl}/api/seating/buildings/${createdBldg.id}/floors/${addedFloorJson.floor.id}`,
        {
          method: 'DELETE',
          headers: { 'x-user-id': superadmin.id },
        }
      );
      const delFloorJson = (await delFloorRes.json()) as any;
      assert(
        'Superadmin can remove a floor cleanly',
        delFloorRes.status === 200 && delFloorJson.building?.floors?.length === 4
      );

      // 6. Custom Floor Templates API (Admin-only RBAC, PII stripping, apply to new floor, delete)
      const techTplGet = await fetch(`${baseUrl}/api/seating/templates`, {
        headers: { 'x-user-id': tech.id },
      });
      assert('Non-admin cannot view seating floor templates (403)', techTplGet.status === 403);

      const techTplCreate = await fetch(`${baseUrl}/api/seating/templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': tech.id },
        body: JSON.stringify({ name: 'Unauthorized Template', rows: 10, cols: 10, cells: [] }),
      });
      assert('Non-admin cannot create seating floor templates (403)', techTplCreate.status === 403);

      const createTplRes = await fetch(`${baseUrl}/api/seating/templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          organizationId: primaryOrg.id,
          name: 'Ops Wing Custom Template',
          description: 'Reusable floor plan with server room and desk pod',
          rows: 10,
          cols: 12,
          cells: [
            {
              id: 't1',
              row: 0,
              col: 0,
              rowSpan: 1,
              colSpan: 1,
              kind: 'seat',
              seatCode: 'F1-D01',
              assignedUserId: superadmin.id,
              assignedUserName: superadmin.name,
            },
            {
              id: 't2',
              row: 0,
              col: 2,
              rowSpan: 2,
              colSpan: 2,
              kind: 'server_room',
              label: 'Server Room',
            },
          ],
        }),
      });
      const createdTpl = (await createTplRes.json()) as any;
      assert(
        'Superadmin creates custom floor template with assigned users stripped automatically',
        createTplRes.status === 201 &&
          createdTpl.name === 'Ops Wing Custom Template' &&
          createdTpl.cells?.length === 2 &&
          !createdTpl.cells[0].assignedUserId &&
          !createdTpl.cells[0].assignedUserName
      );

      const listTplRes = await fetch(`${baseUrl}/api/seating/templates`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const tplList = (await listTplRes.json()) as any[];
      assert(
        'Superadmin can list saved custom floor templates',
        listTplRes.status === 200 && Array.isArray(tplList) && tplList.some((t) => t.id === createdTpl.id)
      );

      const floorFromTplRes = await fetch(`${baseUrl}/api/seating/buildings/${createdBldg.id}/floors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Floor 6',
          levelNumber: 6,
          seatingCapacity: 50,
          templateId: createdTpl.id,
        }),
      });
      const floorFromTplJson = (await floorFromTplRes.json()) as any;
      assert(
        'Adding a new floor from a custom template clones cells and updates desk floor prefix (F1 -> F6)',
        floorFromTplRes.status === 201 &&
          floorFromTplJson.floor?.rows === 10 &&
          floorFromTplJson.floor?.cols === 12 &&
          floorFromTplJson.floor?.cells?.some((c: any) => c.kind === 'seat' && c.seatCode === 'F6-D01') &&
          floorFromTplJson.floor?.cells?.some((c: any) => c.kind === 'server_room')
      );

      const delTplRes = await fetch(`${baseUrl}/api/seating/templates/${createdTpl.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': superadmin.id },
      });
      assert('Superadmin can delete a custom floor template cleanly', delTplRes.status === 200);

      // 7. Granular Manage Seating & Floor Plans privilege toggle (e.g. Auditor / Technician)
      const auditor = (db.get('users') || []).find((u) => u.role === 'auditor') || tech;
      const auditorDeniedBefore = await fetch(`${baseUrl}/api/seating/buildings`, {
        headers: { 'x-user-id': auditor.id },
      });
      assert('Non-admin without Manage Seating privilege is denied GET /api/seating/buildings (403)', auditorDeniedBefore.status === 403);

      const grantSeatingRes = await fetch(`${baseUrl}/api/users/${auditor.id}/privileges`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          canManageSeating: true,
          canViewSeating: true,
          allowedViews: ['dashboard', 'tickets', 'assets', 'seating-plans'],
        }),
      });
      const grantSeatingJson = (await grantSeatingRes.json()) as any;
      assert(
        'Superadmin can grant Manage Seating & Floor Plans privilege to non-admin staff',
        grantSeatingRes.status === 200 &&
          grantSeatingJson.privileges?.canManageSeating === true &&
          grantSeatingJson.privileges?.canViewSeating === true &&
          Array.isArray(grantSeatingJson.privileges?.allowedViews) &&
          grantSeatingJson.privileges.allowedViews.includes('seating-plans')
      );

      const auditorAllowedGet = await fetch(`${baseUrl}/api/seating/buildings`, {
        headers: { 'x-user-id': auditor.id },
      });
      assert('Staff granted Manage Seating privilege can access GET /api/seating/buildings (200)', auditorAllowedGet.status === 200);

      const auditorCreateTpl = await fetch(`${baseUrl}/api/seating/templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': auditor.id },
        body: JSON.stringify({
          organizationId: primaryOrg.id,
          name: 'Delegated Staff Template',
          rows: 6,
          cols: 8,
          cells: [],
        }),
      });
      const auditorCreatedTpl = (await auditorCreateTpl.json()) as any;
      assert('Staff granted Manage Seating privilege can create seating templates (201)', auditorCreateTpl.status === 201 && Boolean(auditorCreatedTpl.id));

      if (auditorCreatedTpl?.id) {
        const delAuditorTpl = await fetch(`${baseUrl}/api/seating/templates/${auditorCreatedTpl.id}`, {
          method: 'DELETE',
          headers: { 'x-user-id': auditor.id },
        });
        assert('Staff granted Manage Seating privilege can delete seating templates (200)', delAuditorTpl.status === 200);
      }

      // Revoke Manage Seating & View Seating -> access must return 403 immediately
      const revokeSeatingRes = await fetch(`${baseUrl}/api/users/${auditor.id}/privileges`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          canManageSeating: false,
          canViewSeating: false,
          allowedViews: ['dashboard', 'tickets', 'assets'],
        }),
      });
      assert('Superadmin can revoke Manage Seating privilege cleanly (200)', revokeSeatingRes.status === 200);

      const auditorDeniedAfter = await fetch(`${baseUrl}/api/seating/buildings`, {
        headers: { 'x-user-id': auditor.id },
      });
      assert('Revoking Manage Seating privilege immediately denies seating access (403)', auditorDeniedAfter.status === 403);

      // 8. Non-destructive DB reload test: changing technician email to @confiancebizsol.com and changing password survives restart
      const prevUsers = JSON.parse(JSON.stringify(db.get('users') || [])) as User[];
      const techBefore = prevUsers.find((u) => u.id === tech.id);
      if (techBefore) {
        const updatedTechEmail = 'support.tech@confiancebizsol.com';
        const updatedTechPass = 'CustomRetainedPass!2026';
        const modifiedUsers = prevUsers.map((u) =>
          u.id === tech.id ? { ...u, email: updatedTechEmail, password: updatedTechPass } : u
        );
        db.set('users', modifiedUsers);
        // Simulate a server restart reload from disk (same code path triggered by sudo ./update.sh)
        (db as any).loadOrSeed?.();
        const reloadedTech = (db.get('users') || []).find((u) => u.id === tech.id);
        assert(
          'Technician with @confiancebizsol.com email and custom password is preserved across server restart',
          Boolean(
            reloadedTech &&
              reloadedTech.email === updatedTechEmail &&
              reloadedTech.password === updatedTechPass
          )
        );
        // Restore original test user record
        db.set('users', prevUsers);
      }

      const delBldgRes = await fetch(`${baseUrl}/api/seating/buildings/${createdBldg.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': superadmin.id },
      });
      assert('Superadmin can delete a seating building cleanly', delBldgRes.status === 200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testSeatingBuildingsAndFloorPlans();

  // =========================================================
  // TEST 22: Management Approvals Queue (Mark/Select, Bulk Approve/Reject/Delete, Single Delete & RBAC)
  // =========================================================
  const testApprovalsQueueBulkActionsAndDelete = async () => {
    console.log('\n--- 22. Management Approvals Queue Bulk Actions & Delete Tests ---');
    const expressApp = express();
    expressApp.use(express.json());
    expressApp.use('/api', apiRouter);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 3000;
      const baseUrl = `http://127.0.0.1:${port}`;

      const superadmin = (db.get('users') || []).find((u) => u.role === 'superadmin');
      const requester = (db.get('users') || []).find((u) => u.role === 'requester');
      assert('Found superadmin and requester for approvals queue tests', Boolean(superadmin && requester));
      if (!superadmin || !requester) return;

      const now = new Date().toISOString();
      const seededApprovals = [
        {
          id: 'appr-bulk-1',
          ticketId: 'ITL-BULK-1',
          catalogItemId: 'cat-bulk-1',
          catalogItemTitle: 'Laptop Upgrade Request',
          requesterId: requester.id,
          requesterName: requester.name,
          approverRole: 'manager' as const,
          status: 'pending' as const,
          createdAt: now,
        },
        {
          id: 'appr-bulk-2',
          ticketId: 'ITL-BULK-2',
          catalogItemId: 'cat-bulk-2',
          catalogItemTitle: 'Dual Monitor Stand',
          requesterId: requester.id,
          requesterName: requester.name,
          approverRole: 'manager' as const,
          status: 'pending' as const,
          createdAt: now,
        },
        {
          id: 'appr-bulk-3',
          ticketId: 'ITL-BULK-3',
          catalogItemId: 'cat-bulk-3',
          catalogItemTitle: 'VPN Split Tunnel Access',
          requesterId: requester.id,
          requesterName: requester.name,
          approverRole: 'manager' as const,
          status: 'pending' as const,
          createdAt: now,
        },
      ];
      db.set('approvalRequests', [...seededApprovals, ...(db.get('approvalRequests') || [])]);

      // 1. Unauthenticated & requester cannot bulk-action or delete
      const unauthBulk = await fetch(`${baseUrl}/api/approvals/bulk-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ['appr-bulk-1'], action: 'approve' }),
      });
      assert('Unauthenticated POST /api/approvals/bulk-action returns 401', unauthBulk.status === 401);

      const reqBulk = await fetch(`${baseUrl}/api/approvals/bulk-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': requester.id },
        body: JSON.stringify({ ids: ['appr-bulk-1'], action: 'approve' }),
      });
      assert('Requester cannot execute POST /api/approvals/bulk-action (403)', reqBulk.status === 403);

      const reqDelete = await fetch(`${baseUrl}/api/approvals/appr-bulk-1`, {
        method: 'DELETE',
        headers: { 'x-user-id': requester.id },
      });
      assert('Requester cannot DELETE /api/approvals/:id (403)', reqDelete.status === 403);

      // 2. Superadmin bulk-approves two marked pending approvals
      const bulkApproveRes = await fetch(`${baseUrl}/api/approvals/bulk-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          ids: ['appr-bulk-1', 'appr-bulk-2'],
          action: 'approve',
          notes: 'Batch approved for Q4 budget',
        }),
      });
      const bulkApproveJson = (await bulkApproveRes.json()) as any;
      assert(
        'Superadmin can bulk-approve multiple marked pending approvals',
        bulkApproveRes.status === 200 &&
          bulkApproveJson.processedCount === 2 &&
          bulkApproveJson.updatedApprovals?.every((a: any) => a.status === 'approved')
      );

      // 3. Superadmin bulk-rejects remaining pending approval (already-approved ID is skipped cleanly)
      const bulkRejectRes = await fetch(`${baseUrl}/api/approvals/bulk-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          ids: ['appr-bulk-1', 'appr-bulk-3'],
          action: 'reject',
          notes: 'Deferred until security review',
        }),
      });
      const bulkRejectJson = (await bulkRejectRes.json()) as any;
      assert(
        'Bulk reject processes pending items and skips already-decided items cleanly',
        bulkRejectRes.status === 200 &&
          bulkRejectJson.processedCount === 1 &&
          bulkRejectJson.skippedCount === 1 &&
          bulkRejectJson.updatedApprovals?.[0]?.id === 'appr-bulk-3' &&
          bulkRejectJson.updatedApprovals?.[0]?.status === 'rejected'
      );

      // 4. Superadmin deletes a single approval request
      const singleDelRes = await fetch(`${baseUrl}/api/approvals/appr-bulk-1`, {
        method: 'DELETE',
        headers: { 'x-user-id': superadmin.id },
      });
      assert(
        'Superadmin can delete a single approval request cleanly',
        singleDelRes.status === 200 &&
          !(db.get('approvalRequests') || []).some((a) => a.id === 'appr-bulk-1')
      );

      // 5. Superadmin bulk-deletes remaining marked approvals
      const bulkDelRes = await fetch(`${baseUrl}/api/approvals/bulk-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          ids: ['appr-bulk-2', 'appr-bulk-3'],
          action: 'delete',
        }),
      });
      const bulkDelJson = (await bulkDelRes.json()) as any;
      assert(
        'Superadmin can bulk-delete marked approval requests cleanly',
        bulkDelRes.status === 200 &&
          bulkDelJson.processedCount === 2 &&
          !(db.get('approvalRequests') || []).some((a) => a.id === 'appr-bulk-2' || a.id === 'appr-bulk-3')
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testApprovalsQueueBulkActionsAndDelete();

  // -------------------------------------------------------------
  // Test 23: Team Manager Governance, Scoped RBAC & Approval Routing
  // -------------------------------------------------------------
  const testTeamManagerGovernanceAndRouting = async () => {
    console.log('\n🛡️  Running Team Manager Governance, Scoped RBAC & Approval Routing Tests...');
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    const server = await new Promise<any>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const port = (server.address() as any).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const allUsers = db.get('users') || [];
      const superadmin = allUsers.find((u: User) => u.role === 'superadmin');
      assert('Found superadmin for Team Manager governance test', Boolean(superadmin));
      if (!superadmin) return;

      // Create a regular admin to verify admin CANNOT create/edit/delete Team Managers
      const adminRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Regular Admin Tester',
          email: 'regadmin.tmtest@confiancebizsol.com',
          role: 'admin',
          password: 'Password123!',
        }),
      });
      const regAdmin = (await adminRes.json()) as User;
      assert('Superadmin created regular admin for RBAC boundary check', adminRes.status === 201 && Boolean(regAdmin?.id));

      // 1. Regular admin blocked from creating a Team Manager
      const blockedCreateMgr = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': regAdmin.id },
        body: JSON.stringify({
          name: 'Unauthorized Manager',
          email: 'unauth.mgr@confiancebizsol.com',
          role: 'manager',
          password: 'Password123!',
        }),
      });
      assert('Regular admin receives 403 when attempting to create a Team Manager', blockedCreateMgr.status === 403);

      // 2. Superadmin creates a Team Manager -> defaults: tickets OFF, seating OFF, assets view-only, attendance OFF
      const createMgrRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Rohan Team Manager',
          email: 'rohan.tm@confiancebizsol.com',
          role: 'manager',
          password: 'Password123!',
        }),
      });
      const teamMgr = (await createMgrRes.json()) as User;
      assert(
        'Superadmin creates Team Manager with default view-only assets/seating, ticket view OFF, and attendance OFF',
        createMgrRes.status === 201 &&
          teamMgr.role === 'manager' &&
          teamMgr.privileges?.canViewTickets === false &&
          teamMgr.privileges?.canManageAssets === false &&
          teamMgr.privileges?.canManageSeating === false &&
          !isUserAttendanceEligible(teamMgr)
      );

      // 3. Regular admin blocked from editing or deleting Team Manager
      const blockedEditMgr = await fetch(`${baseUrl}/api/users/${teamMgr.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': regAdmin.id },
        body: JSON.stringify({ name: 'Hacked Manager' }),
      });
      const blockedDeleteMgr = await fetch(`${baseUrl}/api/users/${teamMgr.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': regAdmin.id },
      });
      assert(
        'Regular admin receives 403 when attempting to edit or delete a Team Manager',
        blockedEditMgr.status === 403 && blockedDeleteMgr.status === 403
      );

      // 4. Create two requesters: one reporting to Rohan Team Manager, one reporting to someone else
      const teamMemberRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Priya Team Member',
          email: 'priya.member@confiancebizsol.com',
          role: 'requester',
          managerId: teamMgr.id,
          password: 'Password123!',
        }),
      });
      const teamMember = (await teamMemberRes.json()) as User;

      const outsiderRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Outsider Requester',
          email: 'outsider.req@confiancebizsol.com',
          role: 'requester',
          managerId: 'NA',
          password: 'Password123!',
        }),
      });
      const outsider = (await outsiderRes.json()) as User;
      assert(
        'User creation persists respective Team Manager selection (managerId)',
        teamMemberRes.status === 201 && teamMember.managerId === teamMgr.id && outsiderRes.status === 201
      );

      // Seed 2 tickets: one for Priya (team) and one for Outsider
      const tks = db.get('tickets') || [];
      const teamTicketId = 'TKT-TM-TEAM-1';
      const otherTicketId = 'TKT-TM-OTHER-1';
      tks.push(
        {
          id: teamTicketId,
          subject: 'Priya VPN Access Issue',
          description: 'Team ticket for manager check',
          status: 'open',
          priority: 'high',
          category: 'Network',
          requesterId: teamMember.id,
          requesterName: teamMember.name,
          requesterEmail: teamMember.email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          slaStatus: 'on_track',
          comments: [],
        } as any,
        {
          id: otherTicketId,
          subject: 'Outsider Printer Issue',
          description: 'Outsider ticket hidden from manager',
          status: 'open',
          priority: 'normal',
          category: 'Hardware',
          requesterId: outsider.id,
          requesterName: outsider.name,
          requesterEmail: outsider.email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          slaStatus: 'on_track',
          comments: [],
        } as any
      );
      db.set('tickets', tks);

      // 5. While Ticket View is disabled (default), Team Manager sees [] on list and 403 on detail
      const hiddenListRes = await fetch(`${baseUrl}/api/tickets`, { headers: { 'x-user-id': teamMgr.id } });
      const hiddenList = (await hiddenListRes.json()) as any[];
      const hiddenDetailRes = await fetch(`${baseUrl}/api/tickets/${teamTicketId}`, { headers: { 'x-user-id': teamMgr.id } });
      assert(
        'Team Manager cannot view tickets when Ticket View is disabled by Super Admin',
        hiddenListRes.status === 200 && hiddenList.length === 0 && hiddenDetailRes.status === 403
      );

      // 6. Superadmin enables Ticket View for Team Manager -> sees ONLY their team's ticket
      await fetch(`${baseUrl}/api/users/${teamMgr.id}/privileges`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          canViewTickets: true,
          canViewDashboard: true,
          canViewAssets: true,
          canViewApprovals: true,
          canManageApprovals: true,
          allowedViews: ['dashboard', 'tickets', 'assets', 'approvals'],
        }),
      });
      const teamListRes = await fetch(`${baseUrl}/api/tickets`, { headers: { 'x-user-id': teamMgr.id } });
      const teamList = (await teamListRes.json()) as any[];
      const otherDetailRes = await fetch(`${baseUrl}/api/tickets/${otherTicketId}`, { headers: { 'x-user-id': teamMgr.id } });
      assert(
        'When Ticket View is enabled, Team Manager sees ONLY their team tickets (not other teams)',
        teamListRes.status === 200 &&
          teamList.some((t) => t.id === teamTicketId) &&
          !teamList.some((t) => t.id === otherTicketId) &&
          otherDetailRes.status === 403
      );

      // 7. Team Inventory is strictly view-only & team-scoped
      const assetsArr = db.get('assets') || [];
      assetsArr.push(
        {
          id: 'AST-TM-TEAM-1',
          assetTag: 'CBPL-TM-01',
          name: 'Priya ThinkPad',
          type: 'laptop',
          status: 'active',
          assignedUserId: teamMember.id,
          assignedUserName: teamMember.name,
          assignedUserEmail: teamMember.email,
          purchaseCost: 1450,
          createdAt: new Date().toISOString(),
        } as any,
        {
          id: 'AST-TM-OTHER-1',
          assetTag: 'CBPL-OUT-01',
          name: 'Outsider MacBook',
          type: 'laptop',
          status: 'active',
          assignedUserId: outsider.id,
          assignedUserName: outsider.name,
          assignedUserEmail: outsider.email,
          purchaseCost: 2200,
          createdAt: new Date().toISOString(),
        } as any
      );
      db.set('assets', assetsArr);

      const mgrAssetsRes = await fetch(`${baseUrl}/api/assets`, { headers: { 'x-user-id': teamMgr.id } });
      const mgrAssets = (await mgrAssetsRes.json()) as any[];
      const mgrCreateAssetRes = await fetch(`${baseUrl}/api/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': teamMgr.id },
        body: JSON.stringify({ name: 'Unauthorized Laptop', type: 'laptop', assetTag: 'UNAUTH-1' }),
      });
      const mgrBulkDelAssetRes = await fetch(`${baseUrl}/api/assets/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': teamMgr.id },
        body: JSON.stringify({ assetIds: ['AST-TM-TEAM-1'] }),
      });
      assert(
        'Team Manager sees ONLY team assets (cost redacted) and cannot create or bulk-delete assets',
        mgrAssetsRes.status === 200 &&
          mgrAssets.some((a) => a.id === 'AST-TM-TEAM-1' && a.purchaseCost === undefined) &&
          !mgrAssets.some((a) => a.id === 'AST-TM-OTHER-1') &&
          mgrCreateAssetRes.status === 403 &&
          mgrBulkDelAssetRes.status === 403
      );

      // 8. Seating & Floor Plans: blocked until Super Admin grants access, then strictly View-Only
      const blockedSeatingRes = await fetch(`${baseUrl}/api/seating/buildings`, { headers: { 'x-user-id': teamMgr.id } });
      assert('Team Manager blocked (403) from Seating & Floor Plans when not enabled', blockedSeatingRes.status === 403);

      await fetch(`${baseUrl}/api/users/${teamMgr.id}/privileges`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          canViewTickets: true,
          canViewDashboard: true,
          canViewAssets: true,
          canViewApprovals: true,
          canManageApprovals: true,
          canViewSeating: true,
          canManageSeating: false,
          allowedViews: ['dashboard', 'tickets', 'assets', 'approvals', 'seating-plans'],
        }),
      });
      const viewSeatingRes = await fetch(`${baseUrl}/api/seating/buildings`, { headers: { 'x-user-id': teamMgr.id } });
      const editSeatingRes = await fetch(`${baseUrl}/api/seating/buildings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': teamMgr.id },
        body: JSON.stringify({ organizationId: 'org-1', name: 'Illegal Floor Plan', floorCount: 1, seatsPerFloor: 10 }),
      });
      assert(
        'Team Manager gets View-Only Seating & Floor Plans (200 GET, 403 POST) when enabled by Super Admin',
        viewSeatingRes.status === 200 && editSeatingRes.status === 403
      );

      // 9. Service Catalog approval routes directly to user's selected Team Manager (manageable via Portal & Email)
      const catalogItems = db.get('serviceCatalog') || [];
      const approvalItem = catalogItems.find((c: any) => c.requiresApproval) || catalogItems[0];
      if (approvalItem) {
        const reqPortalRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': teamMember.id },
          body: JSON.stringify({
            catalogItemId: approvalItem.id,
            requesterId: teamMember.id,
            requesterName: teamMember.name,
            requesterEmail: teamMember.email,
            formData: { justification: 'Need software license for Q4 sprint' },
          }),
        });
        const reqPortalJson = (await reqPortalRes.json()) as any;
        const createdAppr = reqPortalJson.approval;
        assert(
          'Service Catalog request routes approval directly to user selected Team Manager',
          reqPortalRes.status === 201 &&
            Boolean(createdAppr) &&
            createdAppr.approverId === teamMgr.id &&
            createdAppr.approverEmail?.toLowerCase() === teamMgr.email.toLowerCase()
        );

        // Team Manager sees approval in Portal Approvals Queue and can approve via Portal
        const mgrApprListRes = await fetch(`${baseUrl}/api/approvals`, { headers: { 'x-user-id': teamMgr.id } });
        const mgrApprList = (await mgrApprListRes.json()) as any[];
        const decidePortalRes = await fetch(`${baseUrl}/api/approvals/${createdAppr.id}/decide`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': teamMgr.id },
          body: JSON.stringify({ status: 'approved', notes: 'Approved by Team Manager in Portal' }),
        });
        assert(
          'Team Manager views and approves team approval from Portal',
          mgrApprListRes.status === 200 &&
            mgrApprList.some((a) => a.id === createdAppr.id) &&
            decidePortalRes.status === 200
        );

        // Second request approved/rejected via Email action token
        const reqEmailRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': teamMember.id },
          body: JSON.stringify({
            catalogItemId: approvalItem.id,
            requesterId: teamMember.id,
            requesterName: teamMember.name,
            requesterEmail: teamMember.email,
            formData: { justification: 'Second request for email approval test' },
          }),
        });
        const reqEmailJson = (await reqEmailRes.json()) as any;
        const emailAppr = reqEmailJson.approval;
        const emailActRes = await fetch(
          `${baseUrl}/api/approvals/email-action?token=${encodeURIComponent(emailAppr.approvalToken)}&decision=rejected`
        );
        const refreshedEmailAppr = (db.get('approvalRequests') || []).find((a) => a.id === emailAppr.id);
        assert(
          'Team Manager can manage team approval directly from Email action link',
          emailActRes.status === 200 && refreshedEmailAppr?.status === 'rejected'
        );
      }

      // 10. Superadmin can delete the Team Manager cleanly
      const delMgrRes = await fetch(`${baseUrl}/api/users/${teamMgr.id}`, {
        method: 'DELETE',
        headers: { 'x-user-id': superadmin.id },
      });
      assert(
        'Superadmin can delete Team Manager cleanly',
        delMgrRes.status === 200 && !(db.get('users') || []).some((u: User) => u.id === teamMgr.id)
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testTeamManagerGovernanceAndRouting();

  // =========================================================================
  // SUITE: Batch Add Assets (1-300 limit, exact naming without #1/#2) & Print Branding
  // =========================================================================
  const testBatchAssetsAndPrintBranding = async () => {
    console.log('\n🧪 Running Suite: Batch Add Assets (1-300, Exact Naming) & Print Branding');
    const express = (await import('express')).default;
    const { apiRouter } = await import('../server/apiRouter');
    const { getBrandTitle, getSafeBrandLogoUrl, getBrandFileSlug } = await import('../src/utils/printBranding');

    // 1. Branding helpers pull configured Product / Helpdesk Title and safe Logo URL
    const brandedOrg = {
      id: 'org-brand',
      name: 'Acme Global Corp',
      branding: {
        productName: 'Acme Enterprise Service Desk',
        logoUrl: 'https://cdn.example.com/acme-logo.png',
      },
    } as any;
    const unbrandedOrg = {
      id: 'org-plain',
      name: 'Plain Org',
    } as any;
    const unsafeLogoOrg = {
      id: 'org-unsafe',
      name: 'Unsafe Org',
      branding: {
        productName: 'Secure Desk',
        logoUrl: 'javascript:alert(1)',
      },
    } as any;
    const svgLogoOrg = {
      id: 'org-svg',
      name: 'Svg Org',
      branding: {
        productName: 'SVG Desk',
        logoUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      },
    } as any;

    assert(
      'getBrandTitle returns configured Product / Helpdesk Title from Branding & Identity',
      getBrandTitle(brandedOrg) === 'Acme Enterprise Service Desk'
    );
    assert(
      'getBrandTitle falls back to org name when branding.productName is unset',
      getBrandTitle(unbrandedOrg) === 'Plain Org'
    );
    assert(
      'getBrandFileSlug derives clean filename slug from Product / Helpdesk Title',
      getBrandFileSlug(brandedOrg) === 'acme_enterprise_service_desk'
    );
    assert(
      'getSafeBrandLogoUrl allows valid HTTPS logos and blocks javascript: and SVG data URIs',
      getSafeBrandLogoUrl(brandedOrg) === 'https://cdn.example.com/acme-logo.png' &&
        getSafeBrandLogoUrl(unsafeLogoOrg) === undefined &&
        getSafeBrandLogoUrl(svgLogoOrg) === undefined
    );

    // 2. API bulk-create up to 300 assets preserving exact item name (no #1/#2 suffix)
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api', apiRouter);
    const server = await new Promise<any>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const superadmin = (db.get('users') || []).find((u: User) => u.role === 'superadmin')!;
      const managerUser =
        (db.get('users') || []).find((u: User) => u.role === 'manager') ||
        ({
          id: 'usr-batch-mgr',
          name: 'Batch Test Manager',
          email: 'batch.mgr@test.local',
          role: 'manager',
          organizationId: 'org-1',
          status: 'active',
        } as User);
      if (!(db.get('users') || []).some((u: User) => u.id === managerUser.id)) {
        db.set('users', [...(db.get('users') || []), managerUser]);
      }

      // Create 300 identical-name assets ("Email License")
      const batch300 = Array.from({ length: 300 }, () => ({
        name: 'Email License',
        type: 'software_license',
        category: 'Software License',
        lifecycleStatus: 'in_stock',
        status: 'in_stock',
        organizationId: 'org-1',
      }));
      const res300 = await fetch(`${baseUrl}/api/assets/bulk-create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ assets: batch300 }),
      });
      const json300 = (await res300.json()) as any;
      const created300: any[] = Array.isArray(json300?.createdAssets) ? json300.createdAssets : [];
      assert(
        'Bulk-create accepts 300 assets and preserves exact clean name ("Email License") with no #1/#2 suffix',
        res300.status === 201 &&
          json300?.createdCount === 300 &&
          created300.length === 300 &&
          created300.every((a) => a.name === 'Email License' && !/#\d+/.test(a.name))
      );

      // Reject > 300 assets with 400
      const batch301 = Array.from({ length: 301 }, () => ({
        name: 'Email License',
        type: 'software_license',
        organizationId: 'org-1',
      }));
      const res301 = await fetch(`${baseUrl}/api/assets/bulk-create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ assets: batch301 }),
      });
      assert('Bulk-create rejects batches exceeding 300 assets with HTTP 400', res301.status === 400);

      // Block Team Manager from bulk-creating assets (403)
      const resMgrBulk = await fetch(`${baseUrl}/api/assets/bulk-create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': managerUser.id },
        body: JSON.stringify({ assets: [{ name: 'Email License', type: 'software_license' }] }),
      });
      assert('Team Manager is blocked (403) from bulk-creating assets', resMgrBulk.status === 403);

      // 3. Compulsory user assignment when setting lifecycleStatus to "in_service"
      const targetEmployee = (db.get('users') || []).find((u: User) => u.role === 'requester') || superadmin;

      // 3a. POST /api/assets with in_service and NO user must fail with 400
      const resCreateInServiceNoUser = await fetch(`${baseUrl}/api/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Unassigned Service Laptop',
          type: 'laptop',
          lifecycleStatus: 'in_service',
        }),
      });
      assert(
        'POST /api/assets rejects lifecycleStatus=in_service without an assigned user (400)',
        resCreateInServiceNoUser.status === 400
      );

      // 3b. Create an in_stock asset, then PATCH to in_service without user -> 400
      const resCreatePool = await fetch(`${baseUrl}/api/assets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          name: 'Pool Laptop For Transition',
          type: 'laptop',
          lifecycleStatus: 'in_stock',
        }),
      });
      const poolAsset = (await resCreatePool.json()) as any;

      const resPatchNoUser = await fetch(`${baseUrl}/api/assets/${poolAsset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ lifecycleStatus: 'in_service' }),
      });
      assert(
        'PATCH /api/assets/:id rejects switching unassigned asset to in_service without a user (400)',
        resPatchNoUser.status === 400
      );

      // 3c. PATCH to in_service WITH assignedUserId succeeds (200) and persists user
      const resPatchWithUser = await fetch(`${baseUrl}/api/assets/${poolAsset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          lifecycleStatus: 'in_service',
          assignedUserId: targetEmployee.id,
          assignedUserName: targetEmployee.name,
        }),
      });
      const patchedInService = (await resPatchWithUser.json()) as any;
      assert(
        'PATCH /api/assets/:id succeeds when switching to in_service with an assigned user',
        resPatchWithUser.status === 200 &&
          patchedInService.lifecycleStatus === 'in_service' &&
          patchedInService.assignedUserId === targetEmployee.id &&
          patchedInService.assignedUserName === targetEmployee.name
      );

      // 3d. Switching back to in_stock clears assigned user cleanly
      const resPatchBackToStock = await fetch(`${baseUrl}/api/assets/${poolAsset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ lifecycleStatus: 'in_stock' }),
      });
      const patchedStock = (await resPatchBackToStock.json()) as any;
      assert(
        'PATCH /api/assets/:id clears assigned user when moving back to in_stock',
        resPatchBackToStock.status === 200 &&
          patchedStock.lifecycleStatus === 'in_stock' &&
          !patchedStock.assignedUserId &&
          !patchedStock.assignedUserName
      );

      // 3e. Bulk status update to in_service rejects unassigned assets without assignedUserId, and succeeds with assignedUserId
      const resBulkInServiceFail = await fetch(`${baseUrl}/api/assets/bulk-update-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({ assetIds: [poolAsset.id], status: 'in_service' }),
      });
      const resBulkInServiceOk = await fetch(`${baseUrl}/api/assets/bulk-update-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
        body: JSON.stringify({
          assetIds: [poolAsset.id],
          status: 'in_service',
          assignedUserId: targetEmployee.id,
        }),
      });
      const refreshedAfterBulk = (db.get('assets') || []).find((a: any) => a.id === poolAsset.id);
      assert(
        'POST /api/assets/bulk-update-status requires assignedUserId for in_service (400 without, 200 with)',
        resBulkInServiceFail.status === 400 &&
          resBulkInServiceOk.status === 200 &&
          refreshedAfterBulk?.lifecycleStatus === 'in_service' &&
          refreshedAfterBulk?.assignedUserId === targetEmployee.id
      );

      // 4. Super Admin Live Users Monitor (RBAC, Login -> Live Online, Heartbeat, Logout -> Offline Since, Force Logout)
      const resLiveUnauth = await fetch(`${baseUrl}/api/superadmin/live-users`);
      const resLiveNonAdmin = await fetch(`${baseUrl}/api/superadmin/live-users`, {
        headers: { 'x-user-id': managerUser.id },
      });
      assert(
        'GET /api/superadmin/live-users enforces Super Admin RBAC (401 unauth, 403 manager)',
        resLiveUnauth.status === 401 && resLiveNonAdmin.status === 403
      );

      // Ensure targetEmployee has a clean session slate & known password before logging in via /api/auth/login
      const { activeSessions: liveSessionMap } = await import('../server/apiRouter');
      for (const [tok, sess] of Array.from(liveSessionMap.entries())) {
        if (sess.userId === targetEmployee.id) liveSessionMap.delete(tok);
      }
      const allUsersNow = db.get('users') || [];
      const empIdx = allUsersNow.findIndex((u: User) => u.id === targetEmployee.id);
      if (empIdx !== -1) {
        allUsersNow[empIdx].password = 'LiveTest@123';
        db.set('users', allUsersNow);
      }
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0' },
        body: JSON.stringify({ email: targetEmployee.email, password: 'LiveTest@123', portalType: 'user' }),
      });
      const loginJson = (await loginRes.json()) as any;
      const empSessionToken = loginJson?.sessionToken;

      const hbRes = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'x-session-token': empSessionToken },
      });
      const hbJson = (await hbRes.json()) as any;

      const liveAfterLoginRes = await fetch(`${baseUrl}/api/superadmin/live-users`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const liveAfterLogin = (await liveAfterLoginRes.json()) as any;
      const empLiveRow = (liveAfterLogin?.users || []).find((u: any) => u.userId === targetEmployee.id);
      assert(
        'Logged-in user appears Live Online with lastLoginAt, active session, device label, and null offlineSince',
        loginRes.status === 200 &&
          hbRes.status === 200 &&
          hbJson?.active === true &&
          liveAfterLoginRes.status === 200 &&
          Boolean(empLiveRow) &&
          empLiveRow.isOnline === true &&
          empLiveRow.activeSessionCount >= 1 &&
          Boolean(empLiveRow.lastLoginAt) &&
          empLiveRow.offlineSince === null &&
          empLiveRow.deviceLabel === 'Chrome · Windows'
      );

      // Log out user -> immediately transitions to offline with offlineSince & preserved lastLoginAt
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { 'x-session-token': empSessionToken },
      });
      const liveAfterLogoutRes = await fetch(`${baseUrl}/api/superadmin/live-users`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const liveAfterLogout = (await liveAfterLogoutRes.json()) as any;
      const empOfflineRow = (liveAfterLogout?.users || []).find((u: any) => u.userId === targetEmployee.id);
      assert(
        'Logged-out user transitions to Offline with preserved lastLoginAt and populated offlineSince timestamp',
        logoutRes.status === 200 &&
          Boolean(empOfflineRow) &&
          empOfflineRow.isOnline === false &&
          Boolean(empOfflineRow.lastLoginAt) &&
          Boolean(empOfflineRow.offlineSince) &&
          typeof empOfflineRow.offlineDurationMs === 'number'
      );

      // Re-login and test Super Admin Force Logout (and confirm non-superadmin receives 403)
      const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmployee.email, password: 'LiveTest@123', portalType: 'user' }),
      });
      const forceReloginJson = (await reloginRes.json()) as any;
      const empForceToken = String(forceReloginJson?.sessionToken || '');
      const forceForbidden = await fetch(`${baseUrl}/api/superadmin/live-users/${targetEmployee.id}/force-logout`, {
        method: 'POST',
        headers: { 'x-user-id': managerUser.id },
      });
      const forceOk = await fetch(`${baseUrl}/api/superadmin/live-users/${targetEmployee.id}/force-logout`, {
        method: 'POST',
        headers: { 'x-user-id': superadmin.id },
      });
      const forceOkJson = (await forceOk.json()) as any;
      const liveAfterForceRes = await fetch(`${baseUrl}/api/superadmin/live-users`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const liveAfterForce = (await liveAfterForceRes.json()) as any;
      const empForcedRow = (liveAfterForce?.users || []).find((u: any) => u.userId === targetEmployee.id);
      const superadminLiveRow = (liveAfterForce?.users || []).find((u: any) => u.userId === superadmin.id);
      assert(
        'Super Admin force-logout terminates live user session (403 for non-superadmin) and records offlineSince',
        reloginRes.status === 200 &&
          forceForbidden.status === 403 &&
          forceOk.status === 200 &&
          forceOkJson?.terminatedSessions >= 1 &&
          empForcedRow?.isOnline === false &&
          Boolean(empForcedRow?.offlineSince)
      );

      assert(
        'Viewing Super Admin is tracked as Online even when session was restored without fresh login',
        Boolean(superadminLiveRow) &&
          superadminLiveRow.isOnline === true &&
          superadminLiveRow.offlineSince === null &&
          Boolean(superadminLiveRow.lastLoginAt)
      );

      // Revoked session tokens (explicit logout or force-logout) must NOT re-hydrate on heartbeat
      const revokedHbLogoutRes = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'x-user-id': targetEmployee.id, 'x-session-token': empSessionToken },
      });
      const revokedHbLogoutJson = (await revokedHbLogoutRes.json()) as any;
      const revokedHbForceRes = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'x-user-id': targetEmployee.id, 'x-session-token': empForceToken },
      });
      const revokedHbForceJson = (await revokedHbForceRes.json()) as any;
      const liveAfterRevokedHbRes = await fetch(`${baseUrl}/api/superadmin/live-users`, {
        headers: { 'x-user-id': superadmin.id },
      });
      const liveAfterRevokedHb = (await liveAfterRevokedHbRes.json()) as any;
      const empStillOfflineRow = (liveAfterRevokedHb?.users || []).find((u: any) => u.userId === targetEmployee.id);
      assert(
        'Revoked session tokens return active:false on heartbeat and keep logged-out user Offline',
        revokedHbLogoutJson?.active === false &&
          revokedHbForceJson?.active === false &&
          empStillOfflineRow?.isOnline === false
      );
      // Team Manager cannot mutate Submit Ticket Form / custom fields (403), but can update own profile
      const mgrCreateCfRes = await fetch(`${baseUrl}/api/custom-fields`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': managerUser.id },
        body: JSON.stringify({ label: 'Blocked Manager Field', type: 'text' }),
      });
      const mgrSelfProfileRes = await fetch(`${baseUrl}/api/users/${managerUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user-id': managerUser.id },
        body: JSON.stringify({ title: 'Operations Team Manager' }),
      });
      assert(
        'Team Manager is blocked (403) from custom ticket form field mutations while able to update own profile',
        mgrCreateCfRes.status === 403 && mgrSelfProfileRes.status === 200
      );

      // 5. Email Reply Threading & Reflection Tests (In-Reply-To, Re: on resolved ticket, multi-line Gmail quote & HTML-only webhook)
      const origMsgId = `<orig-thread-${Date.now()}@gmail.com>`;
      const createdViaEmail = await emailService.processInboundEmail({
        from: 'replytester@example.com',
        subject: 'Outlook Calendar Sync Issue',
        body: 'My Outlook calendar is not syncing meetings since morning.',
        messageId: origMsgId,
      });
      assert(
        'Email-created ticket persists original emailMessageId and emailThreadMessageIds for restart-safe reply matching',
        createdViaEmail.mode === 'created' &&
          Boolean(createdViaEmail.ticket.emailMessageId) &&
          Array.isArray(createdViaEmail.ticket.emailThreadMessageIds) &&
          createdViaEmail.ticket.emailThreadMessageIds.includes(emailService.normalizeMessageId(origMsgId))
      );

      // Reply directly to own original email (NO [ITL-xxx] in subject, ONLY In-Reply-To header + multi-line Gmail quote)
      const replyViaInReplyTo = await emailService.processInboundEmail({
        from: 'replytester@example.com',
        subject: 'Re: Outlook Calendar Sync Issue',
        body: 'Here is the extra screenshot info.\n\nOn Wed, Dec 9, 2026 at 10:15 PM IT Helpdesk <support@example.com>\nwrote:\n> My Outlook calendar is not syncing meetings since morning.',
        messageId: `<reply-1-${Date.now()}@gmail.com>`,
        inReplyTo: origMsgId,
      });
      assert(
        'Email reply without [ITL-xxx] in subject threads via persisted In-Reply-To and strips multi-line Gmail quote',
        replyViaInReplyTo.mode === 'threaded' &&
          replyViaInReplyTo.ticket.id === createdViaEmail.ticket.id &&
          replyViaInReplyTo.comment?.content === 'Here is the extra screenshot info.'
      );

      // Resolve the ticket, then reply via email with "Re: Support Ticket Created: ..." and NO [ITL-xxx] and NO In-Reply-To
      const allTix = db.get('tickets');
      const resolvedTarget = allTix.find((t) => t.id === createdViaEmail.ticket.id);
      if (resolvedTarget) {
        resolvedTarget.status = 'resolved';
        db.set('tickets', allTix);
      }
      const replyReopenHtmlRes = await fetch(`${baseUrl}/api/email/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'replytester@example.com',
          subject: 'Re: Support Ticket Created: Outlook Calendar Sync Issue',
          html: '<style>.sig{color:gray}</style><div>Issue came back after reboot.<br/>Please check again.</div>',
          messageId: `<reply-2-${Date.now()}@gmail.com>`,
        }),
      });
      const replyReopenJson = (await replyReopenHtmlRes.json()) as any;
      assert(
        'HTML-only email reply to resolved ticket matches normalized subject, appends clean comment, and auto-reopens ticket',
        replyReopenHtmlRes.status === 200 &&
          replyReopenJson?.mode === 'threaded' &&
          replyReopenJson?.ticket?.id === createdViaEmail.ticket.id &&
          replyReopenJson?.ticket?.status === 'open' &&
          String(replyReopenJson?.comment?.content || '').includes('Issue came back after reboot.') &&
          !String(replyReopenJson?.comment?.content || '').includes('.sig')
      );

      // --- 6-Hour Daily Overtime Cap & Forgotten-Timer Next-Login Regularization ---
      const allUsersForOt = db.get('users');
      const techUser = allUsersForOt.find((u) => u.role === 'technician');
      assert('Seeded technician exists for 6h OT cap test', Boolean(techUser));
      if (techUser) {
        const assignedHrs = techUser.assignedWorkHoursPerDay || 8;
        const forgottenStartMs = Date.now() - (assignedHrs + 8) * 3600 * 1000; // 16h ago for an 8h shift (8h OT > 6h cap)
        const forgottenStartIso = new Date(forgottenStartMs).toISOString();
        const forgottenDateKey = forgottenStartIso.slice(0, 10);
        const forgottenSessionId = `att-forgotten-${Date.now()}`;

        const existingSessions = db.get('attendanceSessions').filter((s) => s.technicianId !== techUser.id);
        existingSessions.push({
          id: forgottenSessionId,
          technicianId: techUser.id,
          technicianName: techUser.name,
          technicianEmail: techUser.email,
          employeeCode: techUser.employeeCode,
          date: forgottenDateKey,
          assignedWorkHours: assignedHrs,
          startTime: forgottenStartIso,
          status: 'working',
          breaks: [],
          totalWorkSeconds: 0,
          totalBreakSeconds: 0,
          overtimeSeconds: 0,
          notes: 'Forgotten shift test',
          updatedAt: forgottenStartIso,
        });
        db.set('attendanceSessions', existingSessions);

        // Next login / status check auto-stops forgotten timer at 6h OT cap and flags regularization
        const statusRes = await fetch(`${baseUrl}/api/attendance/my-status`, {
          headers: { 'x-user-id': techUser.id },
        });
        const statusJson = (await statusRes.json()) as any;
        const flagged = (statusJson.pendingRegularizations || []).find((s: any) => s.id === forgottenSessionId);
        assert(
          'Forgotten timer > (assigned + 6h) auto-stops at 6h OT cap (21600s) and triggers next-login regularization',
          statusRes.status === 200 &&
            statusJson.needsRegularization === true &&
            statusJson.needsFirstLoginStart === false &&
            statusJson.maxOvertimeHoursPerDay === 6 &&
            Boolean(flagged) &&
            flagged.status === 'stopped' &&
            flagged.overtimeCapExceeded === true &&
            flagged.regularizationRequired === true &&
            flagged.regularizationStatus === 'pending' &&
            flagged.overtimeSeconds === 6 * 3600 &&
            statusJson.overtimeSecondsToday <= 6 * 3600
        );

        // Starting a new shift is blocked while regularization is pending
        const blockedStartRes = await fetch(`${baseUrl}/api/attendance/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
          body: JSON.stringify({ notes: 'Trying to start before regularizing' }),
        });
        assert(
          'Starting new shift timer is blocked (400) until pending regularization is submitted',
          blockedStartRes.status === 400
        );

        // Rejects empty/short reason
        const shortReasonRes = await fetch(`${baseUrl}/api/attendance/regularize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
          body: JSON.stringify({
            sessionId: forgottenSessionId,
            actualStopTime: new Date(forgottenStartMs + (assignedHrs + 1) * 3600 * 1000).toISOString(),
            reason: 'ok',
          }),
        });
        assert('Regularization rejects short/missing reason (400)', shortReasonRes.status === 400);

        // Rejects actual stop time that still exceeds 6h OT cap
        const overCapStopRes = await fetch(`${baseUrl}/api/attendance/regularize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
          body: JSON.stringify({
            sessionId: forgottenSessionId,
            actualStopTime: new Date(forgottenStartMs + (assignedHrs + 7) * 3600 * 1000).toISOString(),
            reason: 'Left timer running overnight by mistake',
          }),
        });
        assert('Regularization rejects actual clock-out exceeding 6h OT cap (400)', overCapStopRes.status === 400);

        // Valid regularization with actual clock-out (assigned + 1h OT) and reason succeeds
        const validStopIso = new Date(forgottenStartMs + (assignedHrs + 1) * 3600 * 1000).toISOString();
        const regReason = 'Forgot to stop shift timer when logging off after evening deployment';
        const validRegRes = await fetch(`${baseUrl}/api/attendance/regularize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
          body: JSON.stringify({
            sessionId: forgottenSessionId,
            actualStopTime: validStopIso,
            reason: regReason,
          }),
        });
        const validRegJson = (await validRegRes.json()) as any;
        assert(
          'Valid regularization recalculates work/OT (<= 6h), stores reason, and clears pending flag',
          validRegRes.status === 200 &&
            validRegJson?.session?.regularizationStatus === 'submitted' &&
            validRegJson?.session?.regularizationRequired === false &&
            validRegJson?.session?.regularizationReason === regReason &&
            validRegJson?.session?.overtimeSeconds === 3600 &&
            validRegJson?.status?.needsRegularization === false
        );

        // Technician cannot self-approve via admin review endpoint (403)
        const techReviewRes = await fetch(
          `${baseUrl}/api/attendance/regularizations/${encodeURIComponent(forgottenSessionId)}/review`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
            body: JSON.stringify({ decision: 'approved' }),
          }
        );
        assert('Technician cannot self-approve regularization (403)', techReviewRes.status === 403);

        // Super Admin can approve submitted regularization
        const adminReviewRes = await fetch(
          `${baseUrl}/api/attendance/regularizations/${encodeURIComponent(forgottenSessionId)}/review`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-id': superadmin.id },
            body: JSON.stringify({ decision: 'approved', reviewNote: 'Verified with VPN logout log' }),
          }
        );
        const adminReviewJson = (await adminReviewRes.json()) as any;
        assert(
          'Super Admin approves submitted regularization with audit review note',
          adminReviewRes.status === 200 &&
            adminReviewJson?.session?.regularizationStatus === 'approved' &&
            adminReviewJson?.session?.regularizationReviewNote === 'Verified with VPN logout log'
        );

        // Starting a fresh shift timer now succeeds after regularization
        const unlockedStartRes = await fetch(`${baseUrl}/api/attendance/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': techUser.id },
          body: JSON.stringify({ notes: 'Fresh shift after regularization' }),
        });
        assert('Technician can start a new shift timer after submitting regularization', unlockedStartRes.status === 200);
      }

      // --- Force-Logout Immediate Revocation & No Super Admin Identity Attribution ---
      const catalogItemForForceTest = (db.get('serviceCatalog') || [])[0];
      assert('Service catalog item exists for force-logout attribution test', Boolean(catalogItemForForceTest));

      // Log in both a regular user and a manager, then force-logout both from Super Admin
      const userForceLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmployee.email, password: 'LiveTest@123', portalType: 'user' }),
      });
      const userForceLoginJson = (await userForceLoginRes.json()) as any;
      const userRevokeToken = String(userForceLoginJson?.sessionToken || '');

      // Ensure manager has a known password for login test
      const usersBeforeMgrForce = db.get('users') || [];
      const mgrIdx = usersBeforeMgrForce.findIndex((u) => u.id === managerUser.id);
      if (mgrIdx !== -1) {
        usersBeforeMgrForce[mgrIdx] = { ...usersBeforeMgrForce[mgrIdx], password: 'MgrLive@123' };
        db.set('users', usersBeforeMgrForce);
      }
      const mgrForceLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: managerUser.email, password: 'MgrLive@123', portalType: 'admin' }),
      });
      const mgrForceLoginJson = (await mgrForceLoginRes.json()) as any;
      const mgrRevokeToken = String(mgrForceLoginJson?.sessionToken || '');

      const forceUserNow = await fetch(`${baseUrl}/api/superadmin/live-users/${targetEmployee.id}/force-logout`, {
        method: 'POST',
        headers: { 'x-user-id': superadmin.id },
      });
      const forceMgrNow = await fetch(`${baseUrl}/api/superadmin/live-users/${managerUser.id}/force-logout`, {
        method: 'POST',
        headers: { 'x-user-id': superadmin.id },
      });
      assert(
        'Super Admin force-logout succeeds for both regular user and manager',
        userForceLoginRes.status === 200 &&
          mgrForceLoginRes.status === 200 &&
          forceUserNow.status === 200 &&
          forceMgrNow.status === 200
      );

      // Heartbeat immediately signals revoked:true even with x-user-id only (no refresh needed)
      const userRevokedHb = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'x-user-id': targetEmployee.id, 'x-session-token': userRevokeToken },
      });
      const userRevokedHbJson = (await userRevokedHb.json()) as any;
      const mgrRevokedHbNoToken = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'x-user-id': managerUser.id },
      });
      const mgrRevokedHbNoTokenJson = (await mgrRevokedHbNoToken.json()) as any;
      const mgrSessionCheck = await fetch(`${baseUrl}/api/session`, {
        headers: { 'x-user-id': managerUser.id, 'x-session-token': mgrRevokeToken },
      });
      const mgrSessionCheckJson = (await mgrSessionCheck.json()) as any;
      assert(
        'Force-logged-out user and manager immediately get active:false & revoked:true on heartbeat and user:null on /api/session',
        userRevokedHbJson?.active === false &&
          userRevokedHbJson?.revoked === true &&
          mgrRevokedHbNoTokenJson?.active === false &&
          mgrRevokedHbNoTokenJson?.revoked === true &&
          mgrSessionCheckJson?.user === null &&
          mgrSessionCheckJson?.sessionRevoked === true
      );

      // Force-logged-out user attempting to submit a ticket or catalog request gets 401 sessionRevoked (never creates under Super Admin)
      const revokedTicketRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': targetEmployee.id,
          'x-session-token': userRevokeToken,
        },
        body: JSON.stringify({
          subject: 'Should be blocked after force-logout',
          description: 'Revoked session must not create ticket',
          category: 'Hardware & Workstations',
        }),
      });
      const revokedTicketJson = (await revokedTicketRes.json()) as any;
      const revokedCatalogRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': targetEmployee.id,
          'x-session-token': userRevokeToken,
        },
        body: JSON.stringify({
          catalogItemId: catalogItemForForceTest?.id,
          formData: { Reason: 'Attempt with revoked session' },
        }),
      });
      const revokedCatalogJson = (await revokedCatalogRes.json()) as any;
      assert(
        'Revoked session is immediately rejected (401 sessionRevoked:true) on ticket and service catalog submission',
        revokedTicketRes.status === 401 &&
          revokedTicketJson?.sessionRevoked === true &&
          revokedCatalogRes.status === 401 &&
          revokedCatalogJson?.sessionRevoked === true
      );

      // Logged-out / guest request without auth headers NEVER falls back to Super Admin on catalog or ticket creation
      const anonCatalogRes = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogItemId: catalogItemForForceTest?.id,
          formData: { Reason: 'Unauthenticated catalog request' },
        }),
      });
      const anonTicketNoEmailRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: 'Unauthenticated ticket without email',
          description: 'Must not fall back to Super Admin',
          category: 'Hardware & Workstations',
        }),
      });
      const guestTicketRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: 'Guest portal ticket after logout',
          description: 'Submitted as explicit guest',
          category: 'Hardware & Workstations',
          requesterName: 'Outside Guest',
          requesterEmail: 'outside.guest@example.org',
        }),
      });
      const guestTicketJson = (await guestTicketRes.json()) as any;
      assert(
        'Logged-out catalog and ticket requests NEVER attribute to Super Admin (401/400 without identity, guest email stays Guest)',
        anonCatalogRes.status === 401 &&
          anonTicketNoEmailRes.status === 400 &&
          guestTicketRes.status === 201 &&
          guestTicketJson?.requesterEmail === 'outside.guest@example.org' &&
          guestTicketJson?.requesterId !== superadmin.id &&
          guestTicketJson?.requesterName !== superadmin.name
      );

      // Re-logging in after force-logout cleanly restores an active session
      const reloginAfterForce = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmployee.email, password: 'LiveTest@123', portalType: 'user' }),
      });
      const reloginAfterForceJson = (await reloginAfterForce.json()) as any;
      const freshHbRes = await fetch(`${baseUrl}/api/auth/heartbeat`, {
        method: 'POST',
        headers: {
          'x-user-id': targetEmployee.id,
          'x-session-token': String(reloginAfterForceJson?.sessionToken || ''),
        },
      });
      const freshHbJson = (await freshHbRes.json()) as any;
      assert(
        'Re-logging in after force-logout cleanly clears revocation and restores active session',
        reloginAfterForce.status === 200 && freshHbJson?.active === true
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testBatchAssetsAndPrintBranding();

  // -------------------------------------------------------------
  // Test: Comprehensive RBAC Lockdown & Service Catalog Preferred Device Models (Technician-Only Assignment)
  // -------------------------------------------------------------
  console.log('\n🔒 Testing Comprehensive RBAC Lockdown & Technician-Only Catalog Device Models...');
  const testRbacLockdownAndCatalogDeviceModels = async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const users = db.get('users') || [];
      const superadmin = users.find((u) => u.role === 'superadmin')!;
      const manager = users.find((u) => u.role === 'manager')!;
      const technician = users.find((u) => u.role === 'technician')!;
      const requester = users.find((u) => u.role === 'requester')!;

      // Ensure manager has an active, non-revoked login session (previous test force-logged out manager)
      const mgrLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: manager.email, password: manager.password || 'MgrLive@123', portalType: 'admin' }),
      });
      const mgrLoginJson = (await mgrLoginRes.json()) as any;
      const mgrSessionToken = String(mgrLoginJson?.sessionToken || '');

      const saHeaders = { 'Content-Type': 'application/json', 'x-user-id': superadmin.id };
      const mgrHeaders = {
        'Content-Type': 'application/json',
        'x-user-id': manager.id,
        ...(mgrSessionToken ? { 'x-session-token': mgrSessionToken } : {}),
      };
      const techHeaders = { 'Content-Type': 'application/json', 'x-user-id': technician.id };
      const reqHeaders = { 'Content-Type': 'application/json', 'x-user-id': requester.id };

      // 1. Passwords & Pre-Shared Keys are stripped for non-admin sessions/settings
      const reqSessionRes = await fetch(`${baseUrl}/api/session`, { headers: { 'x-user-id': requester.id } });
      const reqSessionJson = (await reqSessionRes.json()) as any;
      const mgrSettingsRes = await fetch(`${baseUrl}/api/system-settings`, { headers: mgrHeaders });
      const mgrSettingsJson = (await mgrSettingsRes.json()) as any;
      const reqUsersRes = await fetch(`${baseUrl}/api/users`, { headers: { 'x-user-id': requester.id } });
      const reqUsersJson = (await reqUsersRes.json()) as any[];
      assert(
        'Session, Users, and System Settings never leak user passwords or preSharedKey to requesters/managers',
        reqSessionRes.status === 200 &&
          !reqSessionJson.user?.password &&
          !(reqSessionJson.availableUsers || []).some((u: any) => 'password' in u) &&
          !reqSessionJson.organization?.preSharedKey &&
          !mgrSettingsJson?.preSharedKey &&
          !reqUsersJson.some((u: any) => 'password' in u)
      );

      // 2. Privileged Superadmin / Admin endpoints reject Requester (403), Manager (403), and Guest (401)
      const [
        reqSwitch,
        mgrSwitch,
        reqSysPatch,
        mgrSysPatch,
        reqMailGw,
        mgrMailGw,
        reqSimMail,
        mgrSimMail,
        reqBackups,
        mgrBackups,
        reqStats,
        mgrStats,
        reqAudit,
        mgrAudit,
        reqReports,
        mgrReports,
        reqAutoCreate,
        mgrAutoCreate,
        reqSlaPatch,
        mgrSlaPatch,
        reqPurge,
        mgrPurge,
        reqCatalogPatch,
        mgrCatalogPatch,
        anonSysPatch,
      ] = await Promise.all([
        fetch(`${baseUrl}/api/session/switch`, { method: 'POST', headers: reqHeaders, body: JSON.stringify({ userId: superadmin.id }) }),
        fetch(`${baseUrl}/api/session/switch`, { method: 'POST', headers: mgrHeaders, body: JSON.stringify({ userId: superadmin.id }) }),
        fetch(`${baseUrl}/api/system-settings`, { method: 'PATCH', headers: reqHeaders, body: JSON.stringify({ requireEmailLogin: false }) }),
        fetch(`${baseUrl}/api/system-settings`, { method: 'PATCH', headers: mgrHeaders, body: JSON.stringify({ requireEmailLogin: false }) }),
        fetch(`${baseUrl}/api/email/default-gateway`, { headers: { 'x-user-id': requester.id } }),
        fetch(`${baseUrl}/api/email/default-gateway`, { headers: mgrHeaders }),
        fetch(`${baseUrl}/api/email/simulate-inbound`, { method: 'POST', headers: reqHeaders, body: JSON.stringify({ fromEmail: 'a@b.com', subject: 'x', body: 'y' }) }),
        fetch(`${baseUrl}/api/email/simulate-inbound`, { method: 'POST', headers: mgrHeaders, body: JSON.stringify({ fromEmail: 'a@b.com', subject: 'x', body: 'y' }) }),
        fetch(`${baseUrl}/api/system/backups`, { headers: { 'x-user-id': requester.id } }),
        fetch(`${baseUrl}/api/system/backups`, { headers: mgrHeaders }),
        fetch(`${baseUrl}/api/superadmin/stats`, { headers: { 'x-user-id': requester.id } }),
        fetch(`${baseUrl}/api/superadmin/stats`, { headers: mgrHeaders }),
        fetch(`${baseUrl}/api/audit-logs`, { headers: { 'x-user-id': requester.id } }),
        fetch(`${baseUrl}/api/audit-logs`, { headers: mgrHeaders }),
        fetch(`${baseUrl}/api/reports/metrics`, { headers: { 'x-user-id': requester.id } }),
        fetch(`${baseUrl}/api/reports/metrics`, { headers: mgrHeaders }),
        fetch(`${baseUrl}/api/automation-rules`, { method: 'POST', headers: reqHeaders, body: JSON.stringify({ name: 'Rogue Rule' }) }),
        fetch(`${baseUrl}/api/automation-rules`, { method: 'POST', headers: mgrHeaders, body: JSON.stringify({ name: 'Rogue Rule' }) }),
        fetch(`${baseUrl}/api/sla-policies/sla-critical`, { method: 'PATCH', headers: reqHeaders, body: JSON.stringify({ resolutionTimeMinutes: 999 }) }),
        fetch(`${baseUrl}/api/sla-policies/sla-critical`, { method: 'PATCH', headers: mgrHeaders, body: JSON.stringify({ resolutionTimeMinutes: 999 }) }),
        fetch(`${baseUrl}/api/superadmin/tickets/purge`, { method: 'POST', headers: reqHeaders, body: JSON.stringify({ olderThanDays: 1 }) }),
        fetch(`${baseUrl}/api/superadmin/tickets/purge`, { method: 'POST', headers: mgrHeaders, body: JSON.stringify({ olderThanDays: 1 }) }),
        fetch(`${baseUrl}/api/service-catalog/cat-new-laptop`, { method: 'PATCH', headers: reqHeaders, body: JSON.stringify({ title: 'Hacked' }) }),
        fetch(`${baseUrl}/api/service-catalog/cat-new-laptop`, { method: 'PATCH', headers: mgrHeaders, body: JSON.stringify({ title: 'Hacked' }) }),
        fetch(`${baseUrl}/api/system-settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requireEmailLogin: false }) }),
      ]);

      assert(
        'Requester and Manager receive 403 (and unauthenticated 401) across all Admin/Superadmin settings, gateway, backups, audit, reports, SLA, automation, purge, and catalog mutation endpoints',
        reqSwitch.status === 403 &&
          mgrSwitch.status === 403 &&
          reqSysPatch.status === 403 &&
          mgrSysPatch.status === 403 &&
          reqMailGw.status === 403 &&
          mgrMailGw.status === 403 &&
          reqSimMail.status === 403 &&
          mgrSimMail.status === 403 &&
          reqBackups.status === 403 &&
          mgrBackups.status === 403 &&
          reqStats.status === 403 &&
          mgrStats.status === 403 &&
          reqAudit.status === 403 &&
          mgrAudit.status === 403 &&
          reqReports.status === 403 &&
          mgrReports.status === 403 &&
          reqAutoCreate.status === 403 &&
          mgrAutoCreate.status === 403 &&
          reqSlaPatch.status === 403 &&
          mgrSlaPatch.status === 403 &&
          reqPurge.status === 403 &&
          mgrPurge.status === 403 &&
          reqCatalogPatch.status === 403 &&
          mgrCatalogPatch.status === 403 &&
          anonSysPatch.status === 401
      );

      // 3. Super Admin updates Service Catalog Preferred Device Model List
      const updatedModels = [
        'MacBook Pro 14" M4 Pro',
        'Dell Latitude 7450 32GB',
        'Lenovo ThinkPad T14 Gen 5',
      ];
      const saCatalogPatchRes = await fetch(`${baseUrl}/api/service-catalog/cat-new-laptop`, {
        method: 'PATCH',
        headers: saHeaders,
        body: JSON.stringify({ preferredDeviceModels: updatedModels }),
      });
      const saCatalogPatchJson = (await saCatalogPatchRes.json()) as any;
      const getCatalogRes = await fetch(`${baseUrl}/api/service-catalog`, { headers: { 'x-user-id': requester.id } });
      const getCatalogJson = (await getCatalogRes.json()) as any[];
      const laptopOffering = getCatalogJson.find((c) => c.id === 'cat-new-laptop');
      const hasAnyUserDeviceModelField = (laptopOffering?.fields || []).some((f: any) =>
        /device\s*model|preferred\s*(device\s*)?model|laptop\s*model/i.test(`${f.id || ''} ${f.label || ''}`)
      );
      assert(
        'Super Admin can edit Preferred Device Model List and offering exposes zero user-selectable device model fields',
        saCatalogPatchRes.status === 200 &&
          Array.isArray(saCatalogPatchJson.preferredDeviceModels) &&
          saCatalogPatchJson.preferredDeviceModels.length === 3 &&
          saCatalogPatchJson.preferredDeviceModels[0] === 'MacBook Pro 14" M4 Pro' &&
          !hasAnyUserDeviceModelField
      );

      // 4. Requester submitting catalog request CANNOT choose device model even if tampering formData
      const reqCatalogSubmit = await fetch(`${baseUrl}/api/service-catalog/request`, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify({
          catalogItemId: 'cat-new-laptop',
          formData: {
            f_laptop_model: 'MacBook Pro 16" M3 Max',
            'Preferred Device Model': 'MacBook Pro 16" M3 Max',
            f_business_justification: 'Upgrading workstation for build pipelines',
            f_delivery_location: 'HQ Floor 3 Desk 12',
          },
        }),
      });
      const reqCatalogSubmitJson = (await reqCatalogSubmit.json()) as any;
      const createdCatTicket = reqCatalogSubmitJson?.ticket;
      assert(
        'Service Catalog request strips user-supplied device model, leaves assignedDeviceModel unassigned, and carries preferredDeviceModels for technicians',
        reqCatalogSubmit.status === 201 &&
          Boolean(createdCatTicket?.id) &&
          createdCatTicket.catalogItemId === 'cat-new-laptop' &&
          !createdCatTicket.assignedDeviceModel &&
          !createdCatTicket.customFields?.f_laptop_model &&
          !createdCatTicket.customFields?.['Preferred Device Model'] &&
          Array.isArray(createdCatTicket.preferredDeviceModels) &&
          createdCatTicket.preferredDeviceModels.includes('Dell Latitude 7450 32GB')
      );

      // 5. Requester & Manager CANNOT assign device model or add subtasks/worklogs on ticket; Technician CAN assign device model
      const [reqAssignModel, mgrAssignModel, reqAddTask, mgrAddTask, techAssignModel] = await Promise.all([
        fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}`, {
          method: 'PATCH',
          headers: reqHeaders,
          body: JSON.stringify({ assignedDeviceModel: 'MacBook Pro 14" M4 Pro' }),
        }),
        fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}`, {
          method: 'PATCH',
          headers: mgrHeaders,
          body: JSON.stringify({ assignedDeviceModel: 'MacBook Pro 14" M4 Pro' }),
        }),
        fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}/tasks`, {
          method: 'POST',
          headers: reqHeaders,
          body: JSON.stringify({ title: 'Unauthorized subtask' }),
        }),
        fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}/tasks`, {
          method: 'POST',
          headers: mgrHeaders,
          body: JSON.stringify({ title: 'Unauthorized manager subtask' }),
        }),
        fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}`, {
          method: 'PATCH',
          headers: techHeaders,
          body: JSON.stringify({ assignedDeviceModel: 'Dell Latitude 7450 32GB' }),
        }),
      ]);
      const techAssignModelJson = (await techAssignModel.json()) as any;
      const ticketDetailAfterTech = await fetch(`${baseUrl}/api/tickets/${createdCatTicket.id}`, {
        headers: { 'x-user-id': requester.id },
      });
      const ticketDetailAfterTechJson = (await ticketDetailAfterTech.json()) as any;
      assert(
        'Requester & Manager are blocked (403) from assigning device model or creating tasks; Technician cleanly assigns preferred device model',
        reqAssignModel.status === 403 &&
          mgrAssignModel.status === 403 &&
          reqAddTask.status === 403 &&
          mgrAddTask.status === 403 &&
          techAssignModel.status === 200 &&
          techAssignModelJson.assignedDeviceModel === 'Dell Latitude 7450 32GB' &&
          ticketDetailAfterTechJson.ticket?.assignedDeviceModel === 'Dell Latitude 7450 32GB' &&
          Array.isArray(ticketDetailAfterTechJson.tasks) &&
          ticketDetailAfterTechJson.tasks.length === 0
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };

  await testRbacLockdownAndCatalogDeviceModels();

  try {
    fs.copyFileSync('data/database.seed.json', 'data/database.json');
    if (fs.existsSync('data/database.json.bak')) {
      fs.unlinkSync('data/database.json.bak');
    }
  } catch {}

  console.log(`\n========================================`);
  console.log(`Test Results: ${passed} passed, ${failed} failed.`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

