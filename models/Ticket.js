import mongoose from 'mongoose';

const TicketSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  ticketType: { type: mongoose.Schema.Types.ObjectId, ref: 'TicketType' }, // optional link
  seatLabel: { type: String },  // e.g. "A1" (if usesSeats)
  price: { type: Number, required: true },
  isBooked: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model('Ticket', TicketSchema);
