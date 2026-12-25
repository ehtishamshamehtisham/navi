const crypto = require('crypto');
const { col } = require('./mongo');

const STAGE_NAMES = [
  'Form Submission & Intake Audit',
  'Developer Consultation & Interactive Demo Review',
  'Milestone 1 Advance & Domain Purchase',
  'Site Architecture & Page Assembly',
  'Hosting / LiteSpeed Cloud Hosting Setup',
  'Final Balance Payment & Handover',
];

const STAGE_DESCRIPTIONS = [
  'Business profile received and ICANN domain availability verified.',
  'Interactive wireframe & typography review with lead developer.',
  'Domain locking, DNS configuration & wholesale gateway allocation.',
  'Full responsive layout assembly, WhatsApp conversion hooks & assets.',
  'Dedicated LiteSpeed NVMe node, SSL certificates & database provisioning.',
  'Source code export, root DNS transfer & final project settlement.',
];

const VALID_STAGE_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED', 'AWAITING_PAYMENT'];

class ProjectStore {
  async createApplication(formData) {
    const ticketId = 'WN-' + Math.floor(10000 + Math.random() * 90000);
    const clientId = ticketId.replace('WN-', 'wn') + '-' + crypto.randomBytes(6).toString('hex');
    const now = new Date().toISOString();

    const fullName = (formData.fullName || formData.name || '').trim();
    const businessName = (formData.businessName || formData.brandName || '').trim();
    const industry = (formData.industry || '').trim();
    const city = (formData.city || '').trim();
    const state = (formData.state || '').trim();
    const phone = (formData.phone || '').trim();
    const email = (formData.email || '').trim().toLowerCase();
    const preferredDomain = (formData.preferredDomain || formData.domain || '').trim().toLowerCase();
    const existingSite = (formData.existingSite || '').trim();
    const instagram = (formData.instagram || '').trim();
    const youtube = (formData.youtube || '').trim();
    const facebook = (formData.facebook || '').trim();
    const description = (formData.description || formData.notes || formData.projectBrief || '').trim();
    const assignedDeveloper = 'Liam & Alex (Lead Architects)';

    const [appsCol, stagesCol, billingsCol] = await Promise.all([
      col('applications'),
      col('project_stages'),
      col('project_billings'),
    ]);

    await appsCol.insertOne({
      client_id: clientId,
      ticket_id: ticketId,
      customer_id: formData.customerId || clientId,
      full_name: fullName,
      business_name: businessName,
      industry,
      city,
      state,
      phone,
      email,
      preferred_domain: preferredDomain,
      existing_site: existingSite,
      instagram,
      youtube,
      facebook,
      description,
      assigned_developer: assignedDeveloper,
      current_stage: 2,
      created_at: now,
      updated_at: now,
      raw_data_json: JSON.stringify(formData),
    });

    const stageDocs = STAGE_NAMES.map((name, idx) => {
      const stageNum = idx + 1;
      let status = 'PENDING';
      let startedAt = null;
      let completedAt = null;
      let assignedUser = null;
      let notes = STAGE_DESCRIPTIONS[idx];

      if (stageNum === 1) {
        status = 'COMPLETED';
        startedAt = now;
        completedAt = now;
        assignedUser = 'System Intake Audit';
        notes = 'Form intake completed and verified with ICANN registry.';
      } else if (stageNum === 2) {
        status = 'IN_PROGRESS';
        startedAt = now;
        assignedUser = assignedDeveloper;
        notes = 'Interactive consultation and prototype review ready.';
      }

      return {
        id: `${clientId}_stage_${stageNum}`,
        client_id: clientId,
        ticket_id: ticketId,
        stage_number: stageNum,
        stage_name: name,
        status,
        started_at: startedAt,
        completed_at: completedAt,
        assigned_user: assignedUser,
        notes,
        updated_at: now,
      };
    });

    await stagesCol.insertMany(stageDocs);

    await billingsCol.insertOne({
      client_id: clientId,
      ticket_id: ticketId,
      currency: 'INR',
      design_labor_amount: 0,
      design_labor_original: 18000,
      domain_cost: 1199,
      hosting_cost: 1801,
      other_charges: 0,
      total_cost: 3000,
      milestone1_advance: 1500,
      milestone2_balance: 1500,
      paid_amount: 0,
      payment_status: 'UNPAID',
      updated_at: now,
    });

    await this.logAudit(clientId, 'APPLICATION_CREATED', 'client', fullName || 'Applicant', {
      ticketId,
      preferredDomain,
      industry,
    });

    await this.createNotification(
      clientId,
      'STAGE_CHANGE',
      'Application Intake Completed',
      'Your application was accepted and Stage 2 consultation is in progress.'
    );

    return this.getApplication(clientId);
  }

  async getApplication(clientId) {
    if (!clientId) return null;
    const cleanId = clientId.trim();

    const appsCol = await col('applications');
    const app = await appsCol.findOne({ client_id: cleanId });
    if (!app) return null;

    const [stages, billing, currentPreview, unreadClient, unreadAdmin] = await Promise.all([
      this.getStages(cleanId),
      this.getBilling(cleanId),
      this.getCurrentPreview(cleanId),
      this.getUnreadCount(cleanId, 'client'),
      this.getUnreadCount(cleanId, 'admin'),
    ]);

    let rawData = {};
    try {
      rawData = JSON.parse(app.raw_data_json || '{}');
    } catch (e) {}

    return {
      clientId: app.client_id,
      ticketId: app.ticket_id,
      customerId: app.customer_id,
      fullName: app.full_name,
      businessName: app.business_name,
      industry: app.industry,
      city: app.city,
      state: app.state,
      phone: app.phone,
      email: app.email,
      preferredDomain: app.preferred_domain,
      existingSite: app.existing_site,
      instagram: app.instagram,
      youtube: app.youtube,
      facebook: app.facebook,
      description: app.description,
      assignedDeveloper: app.assigned_developer,
      currentStage: app.current_stage,
      createdAt: app.created_at,
      updatedAt: app.updated_at,
      stages,
      billing,
      currentPreview,
      unreadClientMessages: unreadClient,
      unreadAdminMessages: unreadAdmin,
      rawData,
    };
  }

  async getAllApplications() {
    const appsCol = await col('applications');
    const rows = await appsCol.find({}).sort({ created_at: -1 }).toArray();
    return Promise.all(rows.map(r => this.getApplication(r.client_id)));
  }

  async updateApplication(clientId, updates = {}, actor = { role: 'admin', name: 'Admin' }) {
    const existing = await this.getApplication(clientId);
    if (!existing) throw new Error('Application not found');

    const now = new Date().toISOString();
    const setFields = {};

    if (updates.assignedDeveloper !== undefined) {
      setFields.assigned_developer = updates.assignedDeveloper;
    }
    if (updates.preferredDomain !== undefined) {
      setFields.preferred_domain = updates.preferredDomain.trim().toLowerCase();
    }
    if (updates.description !== undefined) {
      setFields.description = updates.description;
    }

    if (Object.keys(setFields).length > 0) {
      setFields.updated_at = now;
      const appsCol = await col('applications');
      await appsCol.updateOne({ client_id: clientId }, { $set: setFields });
      await this.logAudit(clientId, 'APPLICATION_UPDATED', actor.role, actor.name, updates);
    }

    return this.getApplication(clientId);
  }

  async getStages(clientId) {
    const stagesCol = await col('project_stages');
    const rows = await stagesCol.find({ client_id: clientId.trim() }).sort({ stage_number: 1 }).toArray();

    return rows.map(r => ({
      id: r.id,
      stageNumber: r.stage_number,
      stageName: r.stage_name,
      status: r.status,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      assignedUser: r.assigned_user,
      notes: r.notes,
      updatedAt: r.updated_at,
    }));
  }

  async updateStageStatus(clientId, stageNumber, newStatus, metadata = {}, actor = { role: 'admin', name: 'Admin' }) {
    const cleanNum = Number(stageNumber);
    if (!cleanNum || cleanNum < 1 || cleanNum > 6) {
      throw new Error(`Invalid stage number: ${stageNumber}. Must be between 1 and 6.`);
    }
    const cleanStatus = String(newStatus).toUpperCase().trim();
    if (!VALID_STAGE_STATUSES.includes(cleanStatus)) {
      throw new Error(`Invalid status: ${newStatus}. Allowed: ${VALID_STAGE_STATUSES.join(', ')}`);
    }

    const stages = await this.getStages(clientId);
    const targetStage = stages.find(s => s.stageNumber === cleanNum);
    if (!targetStage) throw new Error(`Stage ${cleanNum} not found for client ${clientId}`);

    if (cleanStatus === 'COMPLETED' && cleanNum > 1) {
      const priorIncomplete = stages.filter(s => s.stageNumber < cleanNum && s.status !== 'COMPLETED');
      if (priorIncomplete.length > 0) {
        throw new Error(`Cannot complete Stage ${cleanNum} until prior stages (${priorIncomplete.map(s => s.stageNumber).join(', ')}) are completed.`);
      }
    }

    const now = new Date().toISOString();
    let completedAt = targetStage.completedAt;
    let startedAt = targetStage.startedAt;

    if (cleanStatus === 'COMPLETED') {
      completedAt = now;
      if (!startedAt) startedAt = now;
    } else if (cleanStatus === 'IN_PROGRESS' || cleanStatus === 'AWAITING_PAYMENT') {
      if (!startedAt) startedAt = now;
      completedAt = null;
    }

    const assignedUser = metadata.assignedUser || targetStage.assignedUser || actor.name;
    const notes = metadata.notes !== undefined ? metadata.notes : targetStage.notes;

    const [stagesCol, appsCol] = await Promise.all([col('project_stages'), col('applications')]);

    await stagesCol.updateOne(
      { client_id: clientId, stage_number: cleanNum },
      {
        $set: {
          status: cleanStatus,
          started_at: startedAt,
          completed_at: completedAt,
          assigned_user: assignedUser,
          notes,
          updated_at: now,
        },
      }
    );

    let nextCurrentStage = cleanNum;
    if (cleanStatus === 'COMPLETED') {
      if (cleanNum < 6) {
        nextCurrentStage = cleanNum + 1;
        const nextStage = stages.find(s => s.stageNumber === nextCurrentStage);
        if (nextStage && nextStage.status === 'PENDING') {
          const nextInitialStatus = (nextCurrentStage === 3 || nextCurrentStage === 6) ? 'AWAITING_PAYMENT' : 'IN_PROGRESS';
          await stagesCol.updateOne(
            { client_id: clientId, stage_number: nextCurrentStage },
            { $set: { status: nextInitialStatus, started_at: now, updated_at: now } }
          );
        }
      }
    } else if (cleanStatus === 'IN_PROGRESS' || cleanStatus === 'AWAITING_PAYMENT') {
      nextCurrentStage = cleanNum;
    }

    await appsCol.updateOne(
      { client_id: clientId },
      { $set: { current_stage: nextCurrentStage, updated_at: now } }
    );

    await this.logAudit(clientId, 'STAGE_STATUS_UPDATED', actor.role, actor.name, {
      stageNumber: cleanNum,
      oldStatus: targetStage.status,
      newStatus: cleanStatus,
      notes,
    });

    await this.createNotification(
      clientId,
      'STAGE_CHANGE',
      `Stage ${cleanNum}: ${targetStage.stageName}`,
      `Status updated to ${cleanStatus} by ${actor.name}.`
    );

    return this.getStages(clientId);
  }

  async getMessages(clientId) {
    const msgsCol = await col('project_messages');
    const rows = await msgsCol.find({ client_id: clientId.trim() }).sort({ created_at: 1 }).toArray();

    return rows.map(r => ({
      id: r.id,
      clientId: r.client_id,
      senderRole: r.sender_role,
      senderId: r.sender_id,
      authorName: r.author_name,
      text: r.message_text,
      isRead: Boolean(r.is_read),
      readAt: r.read_at,
      timestamp: r.created_at,
    }));
  }

  async postMessage(clientId, messageData) {
    const {
      senderRole = 'client',
      senderId = 'user',
      authorName = 'User',
      messageText,
    } = messageData || {};

    if (!messageText || !messageText.trim()) {
      throw new Error('Message text is required.');
    }

    const id = 'msg_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');
    const now = new Date().toISOString();

    const msgsCol = await col('project_messages');
    await msgsCol.insertOne({
      id,
      client_id: clientId.trim(),
      sender_role: senderRole,
      sender_id: senderId,
      author_name: authorName,
      message_text: messageText.trim(),
      is_read: 0,
      read_at: null,
      created_at: now,
    });

    await this.createNotification(
      clientId,
      'MESSAGE',
      `New Message from ${authorName}`,
      messageText.trim().substring(0, 100)
    );

    return {
      id,
      clientId,
      senderRole,
      senderId,
      authorName,
      text: messageText.trim(),
      isRead: false,
      timestamp: now,
    };
  }

  async markMessagesAsRead(clientId, readerRole) {
    const now = new Date().toISOString();
    const targetRoles = readerRole === 'client' ? ['engineer', 'admin', 'system'] : ['client'];
    const msgsCol = await col('project_messages');

    await msgsCol.updateMany(
      { client_id: clientId.trim(), is_read: 0, sender_role: { $in: targetRoles } },
      { $set: { is_read: 1, read_at: now } }
    );
  }

  async getUnreadCount(clientId, role) {
    const targetRoles = role === 'client' ? ['engineer', 'admin', 'system'] : ['client'];
    const msgsCol = await col('project_messages');
    return msgsCol.countDocuments({
      client_id: clientId.trim(),
      is_read: 0,
      sender_role: { $in: targetRoles },
    });
  }

  async getPreviews(clientId) {
    const previewsCol = await col('project_previews');
    const rows = await previewsCol.find({ client_id: clientId.trim() }).sort({ published_at: -1 }).toArray();

    return rows.map(r => ({
      id: r.id,
      clientId: r.client_id,
      version: r.version,
      previewUrl: r.preview_url,
      status: r.status,
      changelogNotes: r.changelog_notes,
      publishedBy: r.published_by,
      publishedAt: r.published_at,
      approvedBy: r.approved_by,
      approvedAt: r.approved_at,
      isCurrent: Boolean(r.is_current),
    }));
  }

  async getCurrentPreview(clientId) {
    const previewsCol = await col('project_previews');
    const row = await previewsCol.findOne({ client_id: clientId.trim(), is_current: 1 });
    if (!row) return null;

    return {
      id: row.id,
      clientId: row.client_id,
      version: row.version,
      previewUrl: row.preview_url,
      status: row.status,
      changelogNotes: row.changelog_notes,
      publishedBy: row.published_by,
      publishedAt: row.published_at,
      approvedBy: row.approved_by,
      approvedAt: row.approved_at,
      isCurrent: true,
    };
  }

  async publishPreview(clientId, data, actor = { role: 'admin', name: 'Developer' }) {
    const {
      previewUrl,
      version = 'v1.0',
      changelogNotes = 'Initial staging preview deployment.',
    } = data || {};

    if (!previewUrl || !previewUrl.trim()) {
      throw new Error('A valid preview URL is required.');
    }

    const cleanUrl = previewUrl.trim();
    const cleanVersion = version.trim();
    const now = new Date().toISOString();
    const id = 'prv_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');

    const previewsCol = await col('project_previews');
    await previewsCol.updateMany(
      { client_id: clientId.trim() },
      { $set: { is_current: 0, status: 'ARCHIVED' } }
    );

    await previewsCol.insertOne({
      id,
      client_id: clientId.trim(),
      version: cleanVersion,
      preview_url: cleanUrl,
      status: 'PUBLISHED',
      changelog_notes: changelogNotes.trim(),
      published_by: actor.name,
      published_at: now,
      approved_by: null,
      approved_at: null,
      is_current: 1,
    });

    await this.postMessage(clientId, {
      senderRole: 'engineer',
      senderId: 'engineer',
      authorName: actor.name,
      messageText: `Staging preview ${cleanVersion} published! Please review the layout in your Sandbox: ${cleanUrl}`,
    });

    await this.createNotification(
      clientId,
      'PREVIEW_PUBLISHED',
      `New Staging Preview: ${cleanVersion}`,
      `Lead developer published ${cleanVersion}. You can inspect desktop and mobile layouts in your sandbox.`
    );

    await this.logAudit(clientId, 'PREVIEW_PUBLISHED', actor.role, actor.name, {
      previewId: id,
      version: cleanVersion,
      previewUrl: cleanUrl,
    });

    return this.getCurrentPreview(clientId);
  }

  async approvePreview(clientId, version, actor = { role: 'client', name: 'Client' }) {
    const current = await this.getCurrentPreview(clientId);
    if (!current) {
      throw new Error('No published preview found to approve.');
    }
    if (version && current.version !== version.trim()) {
      throw new Error(`Approval version mismatch: currently reviewing ${current.version}, attempted to approve ${version}.`);
    }

    const now = new Date().toISOString();
    const previewsCol = await col('project_previews');
    await previewsCol.updateOne(
      { id: current.id },
      { $set: { approved_by: actor.name, approved_at: now } }
    );

    await this.updateStageStatus(clientId, 2, 'COMPLETED', {
      notes: `Interactive demo preview ${current.version} reviewed and formally approved by ${actor.name}.`,
    }, actor);

    await this.updateStageStatus(clientId, 3, 'AWAITING_PAYMENT', {
      notes: 'Demo approved. Advance payment gateway unlocked for domain reservation.',
    }, actor);

    await this.logAudit(clientId, 'DEMO_APPROVED', actor.role, actor.name, {
      previewId: current.id,
      version: current.version,
    });

    await this.createNotification(
      clientId,
      'DEMO_APPROVED',
      'Demo Approved by Client',
      `${actor.name} approved preview ${current.version}. Milestone 1 payment is now ready.`
    );

    await this.postMessage(clientId, {
      senderRole: 'system',
      senderId: 'system',
      authorName: 'WebNavi Milestone Manager',
      messageText: `✓ Client approved interactive demo preview ${current.version}. Stage 2 complete! Advance deposit (Milestone 1) is now unlocked.`,
    });

    return {
      success: true,
      previewId: current.id,
      version: current.version,
      approvedAt: now,
      approvedBy: actor.name,
      nextStage: 3,
    };
  }

  async requestRevision(clientId, version, comment, actor = { role: 'client', name: 'Client' }) {
    if (!comment || !comment.trim()) {
      throw new Error('A detailed revision note or comment is required.');
    }

    const current = await this.getCurrentPreview(clientId);
    const targetVersion = version ? version.trim() : (current ? current.version : 'v1.0');
    const now = new Date().toISOString();
    const id = 'rev_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');

    const revisionsCol = await col('project_revisions');
    await revisionsCol.insertOne({
      id,
      client_id: clientId.trim(),
      preview_id: current ? current.id : null,
      preview_version: targetVersion,
      client_name: actor.name,
      comment: comment.trim(),
      created_at: now,
    });

    await this.updateStageStatus(clientId, 2, 'IN_PROGRESS', {
      notes: `Client requested revisions on ${targetVersion}: "${comment.trim().substring(0, 80)}"`,
    }, actor);

    await this.postMessage(clientId, {
      senderRole: 'client',
      senderId: 'client',
      authorName: actor.name,
      messageText: `📝 Revision requested on ${targetVersion}: ${comment.trim()}`,
    });

    await this.createNotification(
      clientId,
      'REVISION_REQUESTED',
      `Revision Requested on ${targetVersion}`,
      `${actor.name}: "${comment.trim().substring(0, 100)}"`
    );

    await this.logAudit(clientId, 'REVISION_REQUESTED', actor.role, actor.name, {
      revisionId: id,
      version: targetVersion,
      comment: comment.trim(),
    });

    return {
      success: true,
      revisionId: id,
      version: targetVersion,
      comment: comment.trim(),
      createdAt: now,
    };
  }

  async getRevisions(clientId) {
    const revisionsCol = await col('project_revisions');
    const rows = await revisionsCol.find({ client_id: clientId.trim() }).sort({ created_at: -1 }).toArray();

    return rows.map(r => ({
      id: r.id,
      previewId: r.preview_id,
      previewVersion: r.preview_version,
      clientName: r.client_name,
      comment: r.comment,
      createdAt: r.created_at,
    }));
  }

  async getBilling(clientId) {
    const cleanId = clientId.trim();
    const billingsCol = await col('project_billings');
    let billing = await billingsCol.findOne({ client_id: cleanId });

    if (!billing) {
      const now = new Date().toISOString();
      billing = {
        client_id: cleanId,
        currency: 'INR',
        design_labor_amount: 0,
        design_labor_original: 18000,
        domain_cost: 1199,
        hosting_cost: 1801,
        other_charges: 0,
        total_cost: 3000,
        milestone1_advance: 1500,
        milestone2_balance: 1500,
        paid_amount: 0,
        payment_status: 'UNPAID',
        updated_at: now,
      };
      await billingsCol.updateOne({ client_id: cleanId }, { $setOnInsert: billing }, { upsert: true });
    }

    const payments = await this.getPayments(cleanId);
    const paidSum = payments.filter(p => p.status === 'VERIFIED').reduce((sum, p) => sum + p.amount, 0);

    return {
      clientId: billing.client_id,
      currency: billing.currency || 'INR',
      designLaborAmount: billing.design_labor_amount,
      designLaborOriginal: billing.design_labor_original,
      domainCost: billing.domain_cost,
      hostingCost: billing.hosting_cost,
      otherCharges: billing.other_charges,
      totalCost: billing.total_cost,
      milestone1Advance: billing.milestone1_advance,
      milestone2Balance: billing.milestone2_balance,
      paidAmount: paidSum,
      remainingBalance: Math.max(0, billing.total_cost - paidSum),
      paymentStatus: paidSum >= billing.total_cost ? 'PAID' : (paidSum > 0 ? 'PARTIALLY_PAID' : 'UNPAID'),
      updatedAt: billing.updated_at,
      payments,
    };
  }

  async updateBilling(clientId, updates = {}, actor = { role: 'admin', name: 'Admin' }) {
    const existing = await this.getBilling(clientId);
    const now = new Date().toISOString();

    const domainCost = updates.domainCost !== undefined ? Number(updates.domainCost) : existing.domainCost;
    const hostingCost = updates.hostingCost !== undefined ? Number(updates.hostingCost) : existing.hostingCost;
    const otherCharges = updates.otherCharges !== undefined ? Number(updates.otherCharges) : existing.otherCharges;
    const designLabor = updates.designLaborAmount !== undefined ? Number(updates.designLaborAmount) : existing.designLaborAmount;
    const totalCost = designLabor + domainCost + hostingCost + otherCharges;
    const m1 = updates.milestone1Advance !== undefined ? Number(updates.milestone1Advance) : Math.round(totalCost / 2);
    const m2 = Math.max(0, totalCost - m1);

    const billingsCol = await col('project_billings');
    await billingsCol.updateOne(
      { client_id: clientId },
      {
        $set: {
          design_labor_amount: designLabor,
          domain_cost: domainCost,
          hosting_cost: hostingCost,
          other_charges: otherCharges,
          total_cost: totalCost,
          milestone1_advance: m1,
          milestone2_balance: m2,
          updated_at: now,
        },
      }
    );

    await this.logAudit(clientId, 'BILLING_UPDATED', actor.role, actor.name, {
      totalCost,
      milestone1Advance: m1,
      milestone2Balance: m2,
    });

    return this.getBilling(clientId);
  }

  async getPayments(clientId) {
    const paymentsCol = await col('project_payments');
    const rows = await paymentsCol.find({ client_id: clientId.trim() }).sort({ created_at: 1 }).toArray();

    return rows.map(r => ({
      id: r.id,
      clientId: r.client_id,
      milestone: r.milestone,
      amount: r.amount,
      currency: r.currency,
      paymentMethod: r.payment_method,
      reference: r.reference,
      status: r.status,
      verifiedBy: r.verified_by,
      verifiedAt: r.verified_at,
      notes: r.notes,
      createdAt: r.created_at,
    }));
  }

  async recordPayment(clientId, paymentData, actor = { role: 'admin', name: 'Admin' }) {
    const {
      milestone = 'Milestone 1 Advance',
      amount,
      currency = 'INR',
      paymentMethod = 'Bank / UPI Direct',
      reference = 'TXN-' + Math.floor(100000 + Math.random() * 900000),
      notes = 'Verified by administrator.',
    } = paymentData || {};

    const cleanAmount = Number(amount);
    if (!cleanAmount || cleanAmount <= 0) {
      throw new Error('A valid positive payment amount is required.');
    }

    const id = 'pay_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');
    const now = new Date().toISOString();

    const [paymentsCol, billingsCol] = await Promise.all([col('project_payments'), col('project_billings')]);
    await paymentsCol.insertOne({
      id,
      client_id: clientId.trim(),
      milestone: milestone.trim(),
      amount: cleanAmount,
      currency,
      payment_method: paymentMethod,
      reference: reference.trim(),
      status: 'VERIFIED',
      verified_by: actor.name,
      verified_at: now,
      notes: notes.trim(),
      created_at: now,
    });

    const billing = await this.getBilling(clientId);
    const paidSum = billing.paidAmount;

    if (paidSum >= billing.milestone1Advance) {
      try {
        await this.updateStageStatus(clientId, 3, 'COMPLETED', {
          notes: `Milestone 1 Advance (${currency} ${cleanAmount}) verified. Reference: ${reference}`,
        }, actor);
        await this.updateStageStatus(clientId, 4, 'IN_PROGRESS', {
          notes: 'Domain lock confirmed. Site assembly & page generation in progress.',
        }, actor);
      } catch (e) {}
    }

    if (paidSum >= billing.totalCost) {
      try {
        await this.updateStageStatus(clientId, 6, 'COMPLETED', {
          notes: `Final balance verified (${currency} ${cleanAmount}). Reference: ${reference}. Handover complete.`,
        }, actor);
      } catch (e) {}
    }

    const newStatus = paidSum >= billing.totalCost ? 'PAID' : 'PARTIALLY_PAID';
    await billingsCol.updateOne(
      { client_id: clientId },
      { $set: { paid_amount: paidSum, payment_status: newStatus, updated_at: now } }
    );

    await this.postMessage(clientId, {
      senderRole: 'system',
      senderId: 'system',
      authorName: 'WebNavi Accounts Gateway',
      messageText: `💳 Payment verified: ${currency} ${cleanAmount.toFixed(2)} for ${milestone} (Ref: ${reference}). Receipt generated.`,
    });

    await this.createNotification(
      clientId,
      'PAYMENT_VERIFIED',
      `Payment Verified (${currency} ${cleanAmount})`,
      `Receipt generated for ${milestone}. Reference: ${reference}.`
    );

    await this.logAudit(clientId, 'PAYMENT_VERIFIED', actor.role, actor.name, {
      paymentId: id,
      milestone,
      amount: cleanAmount,
      reference,
    });

    return this.getBilling(clientId);
  }

  async createNotification(clientId, type, title, message) {
    const id = 'notif_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');
    const now = new Date().toISOString();

    const notifsCol = await col('project_notifications');
    await notifsCol.insertOne({
      id,
      client_id: clientId.trim(),
      type,
      title,
      message,
      is_read: 0,
      created_at: now,
    });

    return id;
  }

  async getNotifications(clientId) {
    const notifsCol = await col('project_notifications');
    const rows = await notifsCol.find({ client_id: clientId.trim() }).sort({ created_at: -1 }).limit(50).toArray();

    return rows.map(r => ({
      id: r.id,
      clientId: r.client_id,
      type: r.type,
      title: r.title,
      message: r.message,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
    }));
  }

  async markNotificationRead(notificationId) {
    const notifsCol = await col('project_notifications');
    await notifsCol.updateOne({ id: notificationId }, { $set: { is_read: 1 } });
  }

  async logAudit(clientId, action, actorRole, actorName, details = {}) {
    const id = 'aud_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');
    const now = new Date().toISOString();

    const auditsCol = await col('project_audit_logs');
    await auditsCol.insertOne({
      id,
      client_id: clientId.trim(),
      action,
      actor_role: actorRole,
      actor_name: actorName,
      details_json: JSON.stringify(details),
      created_at: now,
    });

    return id;
  }

  async getAuditLogs(clientId) {
    const auditsCol = await col('project_audit_logs');
    const rows = await auditsCol.find({ client_id: clientId.trim() }).sort({ created_at: -1 }).toArray();

    return rows.map(r => {
      let details = {};
      try {
        details = JSON.parse(r.details_json || '{}');
      } catch (e) {}

      return {
        id: r.id,
        action: r.action,
        actorRole: r.actor_role,
        actorName: r.actor_name,
        details,
        timestamp: r.created_at,
      };
    });
  }
}

module.exports = new ProjectStore();
