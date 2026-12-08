import XLSX from 'xlsx';
import { FieldAssessment } from '../models/FieldAssessment.js';

export async function buildAssessmentExport({ user, organizationId, from, to, generatedBy }) {
  const filter = user.role === 'SUPER_ADMIN' ? (organizationId ? { organizationId } : {}) : { organizationId: user.organizationId };
  const start = from ? new Date(from + 'T00:00:00.000Z') : new Date(Date.now() - 365*86400000);
  const end = to ? new Date(to + 'T23:59:59.999Z') : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end || end-start > 366*86400000) throw Object.assign(new Error('Invalid assessment date range (maximum one year).'),{statusCode:400});
  filter.createdAt = { $gte:start, $lte:end };
  const records = await FieldAssessment.find(filter).sort({createdAt:-1}).limit(10000).populate('submittedBy','firstname lastname username email').lean();
  const rows = records.map((r)=>({
    date:r.createdAt, assessmentType:r.assessmentType, siteName:r.siteName, sourceType:r.sourceType,
    region:r.adminLocation?.region||'', zone:r.adminLocation?.zone||'', woreda:r.adminLocation?.woreda||'', kebele:r.adminLocation?.kebele||'',
    details:r.assessmentDetails, infrastructureStatus:r.infrastructureStatus, sanitaryRisks:(r.sanitaryRisks||[]).join('; '),
    waterSecurityImpact:r.waterSecurityImpact, priorityIntervention:r.priorityIntervention,
    ph:r.initialWaterQuality?.ph, turbidity:r.initialWaterQuality?.turbidity, chlorine:r.initialWaterQuality?.chlorine,
    assessedBy:r.assessedBy, submittedBy:r.submittedBy?.username||r.submittedBy?.email||'', notes:r.notes
  }));
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet([{Field:'Export',Value:'HydroOS Field Assessments'},{Field:'Generated at',Value:new Date().toISOString()},{Field:'Exported by',Value:generatedBy},{Field:'Role',Value:user.role},{Field:'Scope',Value:organizationId||(user.role==='SUPER_ADMIN'?'All organizations':user.organizationId)},{Field:'From',Value:start.toISOString()},{Field:'To',Value:end.toISOString()},{Field:'Records',Value:rows.length}]),'Export Summary');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{Notice:'No assessments in this date range'}]),'Assessments');
  return XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
}
