import mongoose from 'mongoose';

const EventSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: String,
  startTime: { type: Date, required: true },
  endTime: Date,
  location: String,
  capacity: { type: Number, required: true },
  usesSeats: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
}, { toJSON: { virtuals: true }, toObject: { virtuals: true } });

EventSchema.virtual('ticketTypes', {
  ref: 'TicketType',
  localField: '_id',
  foreignField: 'event'
});

EventSchema.virtual('tickets', {
  ref: 'Ticket',
  localField: '_id',
  foreignField: 'event'
});

export default mongoose.model('Event', EventSchema);
