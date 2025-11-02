import mongoose from 'mongoose';

const BookingSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  items: [{
    ticketType: { type: mongoose.Schema.Types.ObjectId, ref: 'TicketType' },
    quantity: Number,
    priceEach: Number
  }],
  tickets: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Ticket' }], // reserved ticket documents (seats or generated)
  customerName: String,
  customerEmail: String,
  status: { type: String, enum: ['PENDING', 'CONFIRMED', 'CANCELLED'], default: 'PENDING' },
  totalAmount: { type: Number, default: 0 },
  paymentProvider: String,
  paymentDetails: mongoose.Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model('Booking', BookingSchema);
