const { col } = require('./mongo');
const hostyIndia = require('./hostyindia');

function normalizeTld(rawTld) {
  if (!rawTld || typeof rawTld !== 'string') return '';
  const trimmed = rawTld.trim().toLowerCase();
  return trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
}

class PricingService {
  async syncWholesalePricing() {
    const startTime = Date.now();
    console.log('[PricingService] Initiating wholesale pricing synchronization from HostyIndia...');

    const upstreamData = await hostyIndia.getTldPricing();
    if (!upstreamData || !upstreamData.pricing || typeof upstreamData.pricing !== 'object') {
      throw new Error('HostyIndia returned invalid pricing structure or empty TLD list.');
    }

    const tldEntries = Object.entries(upstreamData.pricing);
    const totalFetched = tldEntries.length;
    const syncedAt = new Date().toISOString();
    const currency = upstreamData.currency || 'INR';

    const pricingCol = await col('domain_tld_pricing');
    const existingDocs = await pricingCol.find({}, { projection: { tld: 1 } }).toArray();
    const existingSet = new Set(existingDocs.map(d => d.tld));

    let insertedCount = 0;
    let updatedCount = 0;
    const ops = [];

    for (const [rawKey, item] of tldEntries) {
      const tld = normalizeTld(item.tld || rawKey);
      if (!tld || tld === '.') continue;

      const wholesaleRegister = Number(item.register);
      const wholesaleRenew = Number(item.renew);
      const wholesaleTransfer = item.transfer != null ? Number(item.transfer) : 0;

      if (isNaN(wholesaleRegister) || isNaN(wholesaleRenew) || wholesaleRegister < 0 || wholesaleRenew < 0) {
        console.warn(`[PricingService] Skipping invalid pricing data for TLD "${tld}": reg=${item.register}, renew=${item.renew}`);
        continue;
      }

      const gracePeriod = item.grace_period_days ? parseInt(item.grace_period_days, 10) : 30;
      const addonsJson = JSON.stringify(item.addons || {});

      if (existingSet.has(tld)) {
        ops.push({
          updateOne: {
            filter: { tld },
            update: {
              $set: {
                wholesale_register: wholesaleRegister,
                wholesale_renew: wholesaleRenew,
                wholesale_transfer: wholesaleTransfer,
                currency,
                grace_period_days: gracePeriod,
                addons_json: addonsJson,
                supplier_source: 'HostyIndia',
                last_synced_at: syncedAt,
              },
            },
          },
        });
        updatedCount++;
      } else {
        ops.push({
          insertOne: {
            document: {
              tld,
              wholesale_register: wholesaleRegister,
              wholesale_renew: wholesaleRenew,
              wholesale_transfer: wholesaleTransfer,
              retail_register: null,
              retail_renew: null,
              retail_transfer: null,
              currency,
              grace_period_days: gracePeriod,
              addons_json: addonsJson,
              is_active: 1,
              allow_loss: 0,
              supplier_source: 'HostyIndia',
              last_synced_at: syncedAt,
              updated_at: syncedAt,
            },
          },
        });
        existingSet.add(tld);
        insertedCount++;
      }
    }

    if (ops.length > 0) {
      await pricingCol.bulkWrite(ops, { ordered: false });
    }

    const elapsedMs = Date.now() - startTime;
    console.log(`[PricingService] Wholesale pricing sync completed in ${elapsedMs}ms: ${insertedCount} inserted, ${updatedCount} updated, ${totalFetched} total.`);

    return {
      success: true,
      totalFetched,
      inserted: insertedCount,
      updated: updatedCount,
      currency,
      syncedAt,
      elapsedMs,
    };
  }

  async getTldPricing(rawTld) {
    const tld = normalizeTld(rawTld);
    if (!tld) return null;
    const pricingCol = await col('domain_tld_pricing');
    const doc = await pricingCol.findOne({ tld });
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return rest;
  }

  async getAllTldPricing(options = {}) {
    const pricingCol = await col('domain_tld_pricing');
    const filter = {};
    if (options.onlyActive) {
      filter.is_active = 1;
    }
    if (options.search && typeof options.search === 'string') {
      const q = options.search.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.tld = { $regex: q, $options: 'i' };
    }
    const docs = await pricingCol.find(filter).sort({ tld: 1 }).toArray();
    return docs.map(({ _id, ...rest }) => rest);
  }

  async getLastSyncInfo() {
    const pricingCol = await col('domain_tld_pricing');
    const docs = await pricingCol.find({}).toArray();
    let activeCount = 0;
    let configuredCount = 0;
    let lossCount = 0;
    let lastSyncedAt = null;
    let currency = 'INR';

    for (const d of docs) {
      if (d.currency) currency = d.currency;
      if (d.is_active === 1 || d.is_active === true) activeCount++;
      if (d.retail_register != null && d.retail_renew != null) configuredCount++;
      if (
        (d.retail_register != null && d.retail_register < d.wholesale_register) ||
        (d.retail_renew != null && d.retail_renew < d.wholesale_renew)
      ) {
        lossCount++;
      }
      if (d.last_synced_at && (!lastSyncedAt || d.last_synced_at > lastSyncedAt)) {
        lastSyncedAt = d.last_synced_at;
      }
    }

    return {
      totalCount: docs.length,
      activeCount,
      configuredCount,
      lossCount,
      currency,
      lastSyncedAt,
    };
  }

  async getAdminTldPricing(options = {}) {
    const page = Math.max(1, parseInt(options.page, 10) || 1);
    const limit = Math.min(250, Math.max(1, parseInt(options.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const filter = {};
    if (options.search && typeof options.search === 'string') {
      const rawQ = options.search.trim().toLowerCase();
      const q = (rawQ.startsWith('.') ? rawQ.slice(1) : rawQ).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.tld = { $regex: q, $options: 'i' };
    }

    if (options.status === 'configured') {
      filter.retail_register = { $ne: null };
      filter.retail_renew = { $ne: null };
    } else if (options.status === 'unconfigured') {
      filter.$or = [{ retail_register: null }, { retail_renew: null }];
    } else if (options.status === 'loss') {
      filter.$expr = {
        $or: [
          { $and: [{ $ne: ['$retail_register', null] }, { $lt: ['$retail_register', '$wholesale_register'] }] },
          { $and: [{ $ne: ['$retail_renew', null] }, { $lt: ['$retail_renew', '$wholesale_renew'] }] },
        ],
      };
    }

    const pricingCol = await col('domain_tld_pricing');
    const allFiltered = await pricingCol.find(filter).toArray();
    const total = allFiltered.length;

    const sortDir = options.order && options.order.toUpperCase() === 'DESC' ? -1 : 1;
    allFiltered.sort((a, b) => {
      let va, vb;
      if (options.sort === 'wholesale_register') { va = a.wholesale_register; vb = b.wholesale_register; }
      else if (options.sort === 'wholesale_renew') { va = a.wholesale_renew; vb = b.wholesale_renew; }
      else if (options.sort === 'retail_register') { va = a.retail_register ?? -1; vb = b.retail_register ?? -1; }
      else if (options.sort === 'retail_renew') { va = a.retail_renew ?? -1; vb = b.retail_renew ?? -1; }
      else if (options.sort === 'profit_register') {
        va = a.retail_register != null ? (a.retail_register - a.wholesale_register) : -999999;
        vb = b.retail_register != null ? (b.retail_register - b.wholesale_register) : -999999;
      } else {
        return a.tld.localeCompare(b.tld) * sortDir;
      }
      if (va === vb) return a.tld.localeCompare(b.tld);
      return (va < vb ? -1 : 1) * sortDir;
    });

    const rows = allFiltered.slice(offset, offset + limit);

    const items = rows.map(({ _id, ...r }) => {
      const profitRegister = r.retail_register != null ? Number((r.retail_register - r.wholesale_register).toFixed(2)) : null;
      const profitRenew = r.retail_renew != null ? Number((r.retail_renew - r.wholesale_renew).toFixed(2)) : null;
      const profitTransfer = r.retail_transfer != null ? Number((r.retail_transfer - r.wholesale_transfer).toFixed(2)) : null;

      const isLossRegister = r.retail_register != null && r.retail_register < r.wholesale_register;
      const isLossRenew = r.retail_renew != null && r.retail_renew < r.wholesale_renew;
      const isLossTransfer = r.retail_transfer != null && r.retail_transfer < r.wholesale_transfer;

      return {
        ...r,
        profit_register: profitRegister,
        profit_renew: profitRenew,
        profit_transfer: profitTransfer,
        is_loss_register: isLossRegister,
        is_loss_renew: isLossRenew,
        is_loss_transfer: isLossTransfer,
        has_loss: isLossRegister || isLossRenew || isLossTransfer,
      };
    });

    const summary = await this.getLastSyncInfo();

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
      summary,
    };
  }

  async updateTldPricing(rawTld, updates = {}) {
    const tld = normalizeTld(rawTld);
    const existing = await this.getTldPricing(tld);
    if (!existing) {
      const err = new Error(`TLD "${tld}" not found in catalog.`);
      err.statusCode = 404;
      throw err;
    }

    const regPrice = updates.retail_register !== undefined
      ? (updates.retail_register === null || updates.retail_register === '' ? null : Number(updates.retail_register))
      : existing.retail_register;

    const renewPrice = updates.retail_renew !== undefined
      ? (updates.retail_renew === null || updates.retail_renew === '' ? null : Number(updates.retail_renew))
      : existing.retail_renew;

    const transferPrice = updates.retail_transfer !== undefined
      ? (updates.retail_transfer === null || updates.retail_transfer === '' ? null : Number(updates.retail_transfer))
      : existing.retail_transfer;

    if (regPrice !== null && (isNaN(regPrice) || regPrice < 0)) {
      const err = new Error('Invalid retail registration price.');
      err.statusCode = 400;
      throw err;
    }
    if (renewPrice !== null && (isNaN(renewPrice) || renewPrice < 0)) {
      const err = new Error('Invalid retail renewal price.');
      err.statusCode = 400;
      throw err;
    }
    if (transferPrice !== null && (isNaN(transferPrice) || transferPrice < 0)) {
      const err = new Error('Invalid retail transfer price.');
      err.statusCode = 400;
      throw err;
    }

    const isLossReg = regPrice !== null && regPrice < existing.wholesale_register;
    const isLossRenew = renewPrice !== null && renewPrice < existing.wholesale_renew;
    const isLossTransfer = transferPrice !== null && transferPrice < existing.wholesale_transfer;
    const isSellingAtLoss = isLossReg || isLossRenew || isLossTransfer;

    const allowLoss = Boolean(updates.allow_loss);
    if (isSellingAtLoss && !allowLoss) {
      const details = [];
      if (isLossReg) details.push(`Registration price (₹${regPrice}) is below wholesale cost (₹${existing.wholesale_register})`);
      if (isLossRenew) details.push(`Renewal price (₹${renewPrice}) is below wholesale cost (₹${existing.wholesale_renew})`);
      if (isLossTransfer) details.push(`Transfer price (₹${transferPrice}) is below wholesale cost (₹${existing.wholesale_transfer})`);

      const err = new Error(`Loss warning: ${details.join('; ')}. Explicit admin approval is required to sell at a loss.`);
      err.statusCode = 400;
      err.code = 'LOSS_WARNING';
      err.requiresApproval = true;
      err.details = { isLossReg, isLossRenew, isLossTransfer };
      throw err;
    }

    const isActive = updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : existing.is_active;
    const nowIso = new Date().toISOString();

    const pricingCol = await col('domain_tld_pricing');
    await pricingCol.updateOne(
      { tld },
      {
        $set: {
          retail_register: regPrice,
          retail_renew: renewPrice,
          retail_transfer: transferPrice,
          allow_loss: allowLoss ? 1 : 0,
          is_active: isActive,
          updated_at: nowIso,
        },
      }
    );

    const updated = await this.getTldPricing(tld);
    const profitRegister = updated.retail_register != null ? Number((updated.retail_register - updated.wholesale_register).toFixed(2)) : null;
    const profitRenew = updated.retail_renew != null ? Number((updated.retail_renew - updated.wholesale_renew).toFixed(2)) : null;

    return {
      ...updated,
      profit_register: profitRegister,
      profit_renew: profitRenew,
    };
  }

  async bulkUpdatePricing(params = {}) {
    const { tlds, markupType, regValue, renewValue, allow_loss = false } = params;
    const pricingCol = await col('domain_tld_pricing');

    let targetDocs = [];
    if (tlds === 'all') {
      targetDocs = await pricingCol.find({}).toArray();
    } else if (tlds === 'unconfigured') {
      targetDocs = await pricingCol.find({ retail_register: null, retail_renew: null }).toArray();
    } else if (Array.isArray(tlds)) {
      const list = tlds.map(normalizeTld).filter(Boolean);
      targetDocs = await pricingCol.find({ tld: { $in: list } }).toArray();
    }

    if (targetDocs.length === 0) {
      throw new Error('No target TLDs specified for bulk update.');
    }

    const nowIso = new Date().toISOString();
    const ops = [];

    for (const item of targetDocs) {
      let newReg = item.retail_register;
      let newRenew = item.retail_renew;

      if (markupType === 'fixed') {
        if (regValue != null && !isNaN(regValue)) {
          newReg = Math.max(0, Number((item.wholesale_register + Number(regValue)).toFixed(2)));
        }
        if (renewValue != null && !isNaN(renewValue)) {
          newRenew = Math.max(0, Number((item.wholesale_renew + Number(renewValue)).toFixed(2)));
        }
      } else if (markupType === 'set') {
        if (regValue != null && !isNaN(regValue)) {
          newReg = Number(Number(regValue).toFixed(2));
        }
        if (renewValue != null && !isNaN(renewValue)) {
          newRenew = Number(Number(renewValue).toFixed(2));
        }
      }

      const isLoss = (newReg !== null && newReg < item.wholesale_register) || (newRenew !== null && newRenew < item.wholesale_renew);
      if (isLoss && !allow_loss) {
        throw new Error(`Bulk update rejected: TLD "${item.tld}" would be priced below wholesale cost without explicit loss approval.`);
      }

      ops.push({
        updateOne: {
          filter: { tld: item.tld },
          update: {
            $set: {
              retail_register: newReg,
              retail_renew: newRenew,
              allow_loss: allow_loss ? 1 : 0,
              updated_at: nowIso,
            },
          },
        },
      });
    }

    if (ops.length > 0) {
      await pricingCol.bulkWrite(ops, { ordered: false });
    }

    return {
      success: true,
      updatedCount: ops.length,
      totalTargets: targetDocs.length,
      timestamp: nowIso,
    };
  }
}

const pricingServiceInstance = new PricingService();

module.exports = pricingServiceInstance;
module.exports.PricingService = PricingService;
