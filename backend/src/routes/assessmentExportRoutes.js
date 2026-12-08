import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { buildAssessmentExport } from '../services/assessmentExportService.js';
import { workbookToPdf, workbookToPptx } from '../services/exportFormatService.js';
const router=express.Router(); router.use(authenticate);
router.get('/assessments',async(req,res,next)=>{
 try{
  if(!['SUPER_ADMIN','ORGANIZATION_ADMIN','SUB_ADMIN'].includes(req.user.role)) return res.status(403).json({success:false,message:'Assessment export is restricted to authorized administrators.'});
  if(req.user.role==='SUB_ADMIN' && !(req.user.permissions||[]).some(p=>['assessments:manage','manage_assessments','assessments'].includes(p))) return res.status(403).json({success:false,message:'Assessment export permission is required.'});
  const workbook=await buildAssessmentExport({user:req.user,organizationId:req.query.organizationId,from:req.query.from,to:req.query.to,generatedBy:req.user.username||req.user.email});
  const format=req.query.format||'xlsx';
  const contentType={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pdf:'application/pdf',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}[format];
  if(!contentType) return res.status(400).json({success:false,message:'Format must be xlsx, pdf, or pptx.'});
  const buffer=format==='xlsx'?workbook:format==='pdf'?workbookToPdf(workbook,'HydroOS Field Assessment Report'):workbookToPptx(workbook,'HydroOS Field Assessment Report');
  await recordAudit({actorUserId:req.user.id,action:'FIELD_ASSESSMENTS_EXPORTED',resourceType:'FieldAssessment',metadata:{format,from:req.query.from||null,to:req.query.to||null},ipAddress:req.ip});
  res.set({'Content-Type':contentType,'Content-Disposition':`attachment; filename="field-assessments-${new Date().toISOString().slice(0,10)}.${format}"`});
  res.send(buffer);
 }catch(error){next(error);}
});
export {router as assessmentExportRoutes};
