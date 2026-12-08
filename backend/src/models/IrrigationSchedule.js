import mongoose from 'mongoose';

const irrigationScheduleSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  zoneName: { type: String, required: true, trim: true, maxlength: 120 },
  targetName: { type: String, required: true, trim: true, maxlength: 120 },
  startAt: { type: Date, required: true, index: true },
  endAt: { type: Date, required: true },
  weekdays: { type: [Number], default: [] },
  frequency: { type: String, enum: ['ONCE', 'DAILY', 'WEEKLY'], default: 'ONCE' },
  status: { type: String, enum: ['SCHEDULED', 'CANCELLED', 'COMPLETED'], default: 'SCHEDULED', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

irrigationScheduleSchema.index({ organizationId: 1, startAt: 1, endAt: 1 });
export const IrrigationSchedule = mongoose.models.IrrigationSchedule || mongoose.model('IrrigationSchedule', irrigationScheduleSchema);
