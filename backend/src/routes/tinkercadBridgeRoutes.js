import express from 'express';
import { Tank } from '../models/Tank.js';
import { TinkercadReading } from '../models/TinkercadReading.js';
const router = express.Router();
router.use(express.json({ limit: '16kb' }));
router.post('/', async (req, res, next) => {
 try {
  const tankId = String(req.body?.tank_id || req.body?.tankId || '');
  const distanceCm = Number(req.body?.distance_cm ?? req.body?.distanceCm);
  if (!/^[a-f0-9]{24}$/i.test(tankId) || !Number.isFinite(distanceCm) || distanceCm < 0) return res.status(400).json({ ok:false, message:'Valid tank_id and non-negative distance_cm are required.' });
  const tank = await Tank.findOne({ _id:tankId, status:'active' }).select('_id organizationId capacity tinkercadConnection');
  if (!tank || !tank.tinkercadConnection?.enabled) return res.status(404).json({ ok:false, message:'Tank Tinkercad connection is not enabled.' });
  const sensorHeightCm = Number(tank.tinkercadConnection.sensorHeightCm);
  if (!Number.isFinite(sensorHeightCm) || sensorHeightCm <= 0 || distanceCm > sensorHeightCm) return res.status(400).json({ ok:false, message:'Distance is outside the configured sensor measurement range.' });
  const waterLevelCm = Math.max(0, sensorHeightCm - distanceCm);
  const waterPercent = Math.round(waterLevelCm / sensorHeightCm * 10000) / 100;
  const waterVolumeLiters = Math.round(tank.capacity * waterPercent) / 100;
  const reading = await TinkercadReading.create({ tankId:tank._id, organizationId:tank.organizationId, distanceCm, waterLevelCm, waterPercent, waterVolumeLiters, source:String(req.body.source || 'Tinkercad Serial Monitor').slice(0,80) });
  await Tank.updateOne({ _id:tank._id }, { $set:{ currentWaterLevel:waterVolumeLiters, lastMeasuredAt:reading.measuredAt } });
  req.app.get('io')?.to?.('organization:'+tank.organizationId).emit('tinkercad:reading', { tankId:tank.id, reading });
  res.status(201).json({ ok:true, reading });
 } catch(error) { next(error); }
});
export { router as tinkercadBridgeRoutes };
