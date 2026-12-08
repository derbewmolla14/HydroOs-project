import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { buildUsersExport, buildAssetsExport, buildTankExport } from '../services/universalExportService.js';
import { workbookToPdf, workbookToPptx } from '../services/exportFormatService.js';

const router = express.Router();
router.use(authenticate);

function sendFile(res, buffer, filename, format) {
  const types = { xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf:'application/pdf', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  res.set({ 'Content-Type':types[format], 'Content-Disposition':`attachment; filename="${filename}"` });
  return res.send(buffer);
}
function renderExport(workbook, format, title) {
  if (format === 'xlsx') return workbook;
  if (format === 'pdf') return workbookToPdf(workbook, title);
  if (format === 'pptx') return workbookToPptx(workbook, title);
  throw Object.assign(new Error('Format must be xlsx, pdf, or pptx.'), { statusCode:400 });
}
router.get('/users', async (req,res,next) => {
  try {
    const buffer=await buildUsersExport({user:req.user,organizationId:req.query.organizationId,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'USERS_EXPORTED',resourceType:'User',metadata:{format:'xlsx',organizationId:req.query.organizationId||null},ipAddress:req.ip});
    const format=req.query.format||'xlsx'; const output=renderExport(buffer,format,'HydroOS Users Export'); return sendFile(res,output,`users-export-${new Date().toISOString().slice(0,10)}.${format}`,format);
  } catch(error){next(error);}
});
router.get('/assets', async (req,res,next) => {
  try {
    const buffer=await buildAssetsExport({user:req.user,organizationId:req.query.organizationId,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'ASSETS_EXPORTED',resourceType:'Asset',metadata:{format:'xlsx',organizationId:req.query.organizationId||null},ipAddress:req.ip});
    const format=req.query.format||'xlsx'; const output=renderExport(buffer,format,'HydroOS Products, Assets and Services Export'); return sendFile(res,output,`products-assets-export-${new Date().toISOString().slice(0,10)}.${format}`,format);
  } catch(error){next(error);}
});
router.get('/tank-data', async (req,res,next) => {
  try {
    const buffer=await buildTankExport({user:req.user,tankId:req.query.tankId,from:req.query.from,to:req.query.to,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'TANK_DATA_EXPORTED',resourceType:'Tank',resourceId:req.query.tankId,metadata:{format:'xlsx',from:req.query.from||null,to:req.query.to||null},ipAddress:req.ip});
    const format=req.query.format||'xlsx'; const output=renderExport(buffer,format,'HydroOS Selected Tank Data Export'); return sendFile(res,output,`tank-${String(req.query.tankId).slice(-8)}-data-${new Date().toISOString().slice(0,10)}.${format}`,format);
  } catch(error){next(error);}
});
export { router as universalExportRoutes };
