import XLSX from 'xlsx';
import { User } from '../models/User.js';
import { Tank } from '../models/Tank.js';
import { Device } from '../models/Device.js';
import { Organization } from '../models/Organization.js';
import { DeviceReading } from '../models/DeviceReading.js';
import { TinkercadReading } from '../models/TinkercadReading.js';

const safeUserFields = ['username','firstname','lastname','email','phone','role','status','permissions','organizationId','lastLoginAt','lastActivityAt','createdAt'];
const tankFields = ['name','code','tankType','shape','capacity','currentWaterLevel','minimumWaterLevel','maximumWaterLevel','status','location','latitude','longitude','adminLocation','installationDate','lastMeasuredAt','organizationId','assignedOperatorId','createdAt'];
const deviceFields = ['identifier','name','deviceType','serviceType','protocol','firmwareVersion','status','lastSeenAt','lastHeartbeatAt','organizationId','tankId','createdAt'];

function pick(row, fields) {
  return Object.fromEntries(fields.map((field) => [field, row[field] instanceof Date ? row[field].toISOString() : row[field] ?? '']));
}
function makeWorkbook(title, meta, sheets) {
  const workbook = XLSX.utils.book_new();
  const summary = [{ Field: 'Export', Value: title }, ...Object.entries(meta).map(([Field, Value]) => ({ Field, Value: Value instanceof Date ? Value.toISOString() : String(Value ?? '') }))];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summary), 'Export Summary');
  for (const [name, rows] of Object.entries(sheets)) {
    const safeName = name.slice(0, 31);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Notice: 'No records in this scope' }]), safeName);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function organizationScope(user, requestedOrganizationId) {
  if (user.role === 'SUPER_ADMIN') return requestedOrganizationId ? { organizationId: requestedOrganizationId } : {};
  return { organizationId: user.organizationId };
}

export async function buildUsersExport({ user, organizationId, generatedBy }) {
  if (!['SUPER_ADMIN','ORGANIZATION_ADMIN','SUB_ADMIN'].includes(user.role)) throw Object.assign(new Error('User export is restricted to authorized administrators.'), { statusCode: 403 });
  if (user.role === 'SUB_ADMIN' && !(user.permissions || []).some((p) => ['users:manage','manage_users','users'].includes(p))) throw Object.assign(new Error('User export permission is required.'), { statusCode: 403 });
  const filter = organizationScope(user, organizationId);
  const users = await User.find({ ...filter, role: { $ne: 'SUPER_ADMIN' } }).select(safeUserFields.join(' ')).sort({ createdAt: -1 }).limit(10000).lean();
  const orgIds = [...new Set(users.map((u) => u.organizationId?.toString()).filter(Boolean))];
  const orgs = await Organization.find({ _id: { $in: orgIds } }).select('name code region zone woreda').lean();
  const orgMap = new Map(orgs.map((o) => [o._id.toString(), o]));
  const rows = users.map((u) => {
    const org = orgMap.get(u.organizationId?.toString());
    return { ...pick(u, safeUserFields), organizationName: org?.name || '', organizationCode: org?.code || '', region: org?.region || '', zone: org?.zone || '', woreda: org?.woreda || '' };
  });
  return makeWorkbook('HydroOS Users Export', { generatedAt: new Date(), exportedBy: generatedBy, exportedRole: user.role, scope: organizationId || (user.role === 'SUPER_ADMIN' ? 'All organizations' : user.organizationId), records: rows.length }, { Users: rows });
}

export async function buildAssetsExport({ user, organizationId, generatedBy }) {
  if (!['SUPER_ADMIN','ORGANIZATION_ADMIN','SUB_ADMIN','OPERATOR'].includes(user.role)) throw Object.assign(new Error('Asset export is not permitted.'), { statusCode: 403 });
  if (user.role === 'SUB_ADMIN' && !(user.permissions || []).some((p) => ['tanks:manage','manage_tanks','tanks','devices:manage','manage_devices','devices'].includes(p))) throw Object.assign(new Error('Asset export permission is required.'), { statusCode: 403 });
  const scope = organizationScope(user, organizationId);
  const tankFilter = { ...scope };
  if (user.role === 'OPERATOR') tankFilter.$or = [{ assignedOperatorId: user.id }, { assignedUserIds: user.id }];
  const tanks = await Tank.find(tankFilter).limit(10000).lean();
  const deviceFilter = { ...scope };
  if (user.role === 'OPERATOR') deviceFilter.tankId = { $in: tanks.map((t) => t._id) };
  const devices = await Device.find(deviceFilter).select(deviceFields.join(' ')).limit(10000).lean();
  const orgs = await Organization.find(scope).select('name code type region zone woreda status subscription').limit(5000).lean();
  const serviceRows = user.role === 'OPERATOR' ? (user.allowedServices || []).map((module) => ({ organizationId: user.organizationId, module, access: 'assigned to operator' })) : orgs.flatMap((o) => (o.subscription?.modules || []).map((module) => ({ organization: o.name, organizationCode: o.code, region: o.region, zone: o.zone, woreda: o.woreda, module, subscriptionStatus: o.subscription?.status, organizationStatus: o.status })));
  return makeWorkbook('HydroOS Products, Assets and Services Export', { generatedAt: new Date(), exportedBy: generatedBy, exportedRole: user.role, scope: organizationId || (user.role === 'SUPER_ADMIN' ? 'All organizations' : user.organizationId), tanks: tanks.length, devices: devices.length, organizations: orgs.length }, {
    Tanks: tanks.map((t) => pick(t, tankFields)),
    Devices: devices.map((d) => pick(d, deviceFields)),
    Organizations: orgs.map((o) => ({ name:o.name,code:o.code,type:o.type,region:o.region,zone:o.zone,woreda:o.woreda,status:o.status,subscriptionStatus:o.subscription?.status,modules:(o.subscription?.modules||[]).join(', ') })),
    Services: serviceRows
  });
}

export async function buildTankExport({ user, tankId, from, to, generatedBy }) {
  const tankFilter = { _id: tankId };
  if (user.role !== 'SUPER_ADMIN') tankFilter.organizationId = user.organizationId;
  if (user.role === 'OPERATOR') tankFilter.$or = [{ assignedOperatorId: user.id }, { assignedUserIds: user.id }];
  const tank = await Tank.findOne(tankFilter).lean();
  if (!tank) throw Object.assign(new Error('Tank not found in your authorized scope.'), { statusCode: 404 });
  const end = to ? new Date(`${to}T23:59:59.999Z`) : new Date();
  const start = from ? new Date(`${from}T00:00:00.000Z`) : new Date(end.getTime() - 30 * 86400000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end || end-start > 366*86400000) throw Object.assign(new Error('Invalid export date range (maximum one year).'), { statusCode: 400 });
  const [readings, tinkercadReadings, devices] = await Promise.all([
    DeviceReading.find({ organizationId:tank.organizationId, tankId:tank._id, measuredAt:{$gte:start,$lte:end} }).sort({measuredAt:1}).limit(20000).lean(),
    TinkercadReading.find({ organizationId:tank.organizationId, tankId:tank._id, measuredAt:{$gte:start,$lte:end} }).sort({measuredAt:1}).limit(20000).lean(),
    Device.find({ organizationId:tank.organizationId, tankId:tank._id }).select(deviceFields.join(' ')).limit(1000).lean()
  ]);
  const readingRows = [...readings.map((r) => ({ measuredAt:r.measuredAt, source:'Device telemetry', waterLevel:r.waterLevel, waterVolume:r.waterVolume, flowRate:r.flowRate, soilMoisture:r.soilMoisture, temperature:r.temperature, ph:r.ph, turbidity:r.turbidity, electricalConductivity:r.electricalConductivity, batteryLevel:r.batteryLevel, deviceId:r.deviceId?.toString() || '' })), ...tinkercadReadings.map((r) => ({ measuredAt:r.measuredAt, source:r.source || 'Tinkercad', distanceCm:r.distanceCm, waterLevelCm:r.waterLevelCm, waterPercent:r.waterPercent, waterVolumeLiters:r.waterVolumeLiters }))].sort((a,b)=>new Date(a.measuredAt)-new Date(b.measuredAt));
  return makeWorkbook('HydroOS Selected Tank Data Export', { generatedAt:new Date(), exportedBy:generatedBy, exportedRole:user.role, tankName:tank.name, tankCode:tank.code, capacityLiters:tank.capacity, currentWaterLevelLiters:tank.currentWaterLevel, status:tank.status, location:tank.location, zone:tank.adminLocation?.zone, woreda:tank.adminLocation?.woreda, dateFrom:start, dateTo:end, readings:readingRows.length, deviceReadings:readings.length, tinkercadReadings:tinkercadReadings.length }, {
    Tank: [pick(tank,tankFields)],
    Devices: devices.map((d)=>pick(d,deviceFields)),
    Readings: readingRows
  });
}
