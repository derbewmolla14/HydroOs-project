import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { buildUsersExport, buildAssetsExport, buildTankExport } from '../services/universalExportService.js';
import XLSX from 'xlsx';

const router = express.Router();
router.use(authenticate);

function sendWorkbook(res, buffer, filename) {
  res.set({ 'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition':`attachment; filename="${filename}"` });
  return res.send(buffer);
}
router.get('/users', async (req,res,next) => {
  try {
    const buffer=await buildUsersExport({user:req.user,organizationId:req.query.organizationId,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'USERS_EXPORTED',resourceType:'User',metadata:{format:'xlsx',organizationId:req.query.organizationId||null},ipAddress:req.ip});
    return sendWorkbook(res,buffer,`users-export-${new Date().toISOString().slice(0,10)}.xlsx`);
  } catch(error){next(error);}
});
router.get('/assets', async (req,res,next) => {
  try {
    const buffer=await buildAssetsExport({user:req.user,organizationId:req.query.organizationId,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'ASSETS_EXPORTED',resourceType:'Asset',metadata:{format:'xlsx',organizationId:req.query.organizationId||null},ipAddress:req.ip});
    return sendWorkbook(res,buffer,`products-assets-export-${new Date().toISOString().slice(0,10)}.xlsx`);
  } catch(error){next(error);}
});
router.get('/tank-data', async (req,res,next) => {
  try {
    const buffer=await buildTankExport({user:req.user,tankId:req.query.tankId,from:req.query.from,to:req.query.to,generatedBy:req.user.username||req.user.email});
    await recordAudit({actorUserId:req.user.id,action:'TANK_DATA_EXPORTED',resourceType:'Tank',resourceId:req.query.tankId,metadata:{format:'xlsx',from:req.query.from||null,to:req.query.to||null},ipAddress:req.ip});
    return sendWorkbook(res,buffer,`tank-${String(req.query.tankId).slice(-8)}-data-${new Date().toISOString().slice(0,10)}.xlsx`);
  } catch(error){next(error);}
});
export { router as universalExportRoutes };
