import mongoose from 'mongoose';
const schema = new mongoose.Schema({
 tankId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tank', required: true, index: true },
 organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
 measuredAt: { type: Date, default: Date.now, required: true, index: true },
 distanceCm: { type: Number, min: 0, required: true },
 waterLevelCm: { type: Number, min: 0, required: true },
 waterPercent: { type: Number, min: 0, max: 100, required: true },
 waterVolumeLiters: { type: Number, min: 0, default: null },
 source: { type: String, default: 'Tinkercad Serial Monitor' }
}, { timestamps: true });
schema.index({ tankId: 1, measuredAt: -1 });
export const TinkercadReading = mongoose.models.TinkercadReading || mongoose.model('TinkercadReading', schema);
