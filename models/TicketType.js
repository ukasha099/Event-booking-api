import mongoose from 'mongoose';

const TicketTypeSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  name: { type: String, required: true },      // e.g., "General", "VIP"
  price: { type: Number, required: true },     // price per ticket
  quantity: { type: Number, required: true }   // remaining quantity
}, { timestamps: true });

export default mongoose.model('TicketType', TicketTypeSchema);
