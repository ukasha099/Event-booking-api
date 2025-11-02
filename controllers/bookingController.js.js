import Ticket from '../models/Ticket.js';
import TicketType from '../models/TicketType.js';
import Event from '../models/Event.js';
import Booking from '../models/Booking.js';
import redisClient from '../config/redis.js';
import { redisConnect } from '../config/redis.js';
import Stripe from 'stripe';

const PAYMENT_MODE = (process.env.PAYMENT_MODE || 'SIMULATED').toUpperCase();
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY || '';
const stripe = STRIPE_KEY ? new Stripe(STRIPE_KEY) : null;

async function invalidateEventsCache() {
  try {
    await redisClient.del('events:list');
  } catch (e) {
    console.warn('Failed to invalidate events cache:', e.message);
  }
}

// Helper: decrement ticketType quantity atomically
async function decrementTicketType(ttId, qty) {
  const updated = await TicketType.findOneAndUpdate(
    { _id: ttId, quantity: { $gte: qty } },
    { $inc: { quantity: -qty } },
    { new: true }
  );
  return updated;
}

export const createBooking = async (req, res, next) => {
  /**
   Request body examples:
   1) Seat selection booking:
     {
       "customerName": "Alice",
       "customerEmail": "a@a.com",
       "seatIds": ["64...","64..."]   // Ticket._id(s)
     }
   2) TicketType booking (no seat selection):
     {
       "customerName":"Bob",
       "customerEmail":"b@b.com",
       "items": [{"ticketTypeId":"ttId", "quantity":2}],
       "paymentMethod": "<stripe_payment_method_id_or_token_optional>"
     }
   Mixed modes are supported: you can reserve seats and also buy non-seat ticket types in one request.
  */
  const body = req.body;
  const eventId = req.params.eventId;

  let reservedTicketIds = [];
  let decrementedTicketTypes = []; // {ttId, qty}
  try {
    // 0. basic checks
    const event = await Event.findById(eventId);
    if (!event) return res.status(404).json({ error: 'Event not found' });

    // 1. Reserve explicit seat tickets (if seatIds provided)
    if (Array.isArray(body.seatIds) && body.seatIds.length > 0) {
      // Atomically mark all requested seat tickets as booked if none of them are already booked
      // Use updateMany filter { _id: {$in: seatIds}, isBooked:false } -> set isBooked:true and check modifiedCount
      const seatIds = body.seatIds;
      const updateResult = await Ticket.updateMany(
        { _id: { $in: seatIds }, isBooked: false, event: eventId },
        { $set: { isBooked: true } }
      );
      if (updateResult.matchedCount !== seatIds.length && updateResult.modifiedCount !== seatIds.length) {
        // not all seats reserved -> roll back any partial set (best-effort)
        // find which were set true and unset them
        const actuallySet = await Ticket.find({ _id: { $in: seatIds }, isBooked: true, event: eventId }, { _id: 1 }).lean();
        if (actuallySet.length) {
          const ids = actuallySet.map(d => d._id);
          await Ticket.updateMany({ _id: { $in: ids }, event: eventId }, { $set: { isBooked: false } });
        }
        return res.status(400).json({ error: 'One or more seats are already reserved' });
      }
      // success: record reserved tickets
      reservedTicketIds = body.seatIds.slice();
    }

    // 2. Reserve ticketTypes by decrementing quantity atomically
    let total = 0;
    const items = [];
    if (Array.isArray(body.items) && body.items.length > 0) {
      for (const it of body.items) {
        const tt = await TicketType.findById(it.ticketTypeId);
        if (!tt) {
          // rollback any seat reservations
          if (reservedTicketIds.length) await Ticket.updateMany({ _id: { $in: reservedTicketIds } }, { $set: { isBooked: false } });
          return res.status(400).json({ error: `TicketType ${it.ticketTypeId} not found` });
        }

        const updated = await decrementTicketType(tt._id, it.quantity);
        if (!updated) {
          // rollback seat reservations and previous ticketType decrements
          if (reservedTicketIds.length) await Ticket.updateMany({ _id: { $in: reservedTicketIds } }, { $set: { isBooked: false } });
          for (const dec of decrementedTicketTypes) {
            await TicketType.findByIdAndUpdate(dec.ttId, { $inc: { quantity: dec.qty } });
          }
          return res.status(400).json({ error: `Not enough quantity for ticket type ${tt.name}` });
        }

        decrementedTicketTypes.push({ ttId: tt._id, qty: it.quantity });
        items.push({ ticketType: tt._id, quantity: it.quantity, priceEach: tt.price });
        total += tt.price * it.quantity;
      }
    }

    // 3. Add price of reserved seat tickets (if any)
    if (reservedTicketIds.length) {
      const reservedTickets = await Ticket.find({ _id: { $in: reservedTicketIds } });
      for (const t of reservedTickets) {
        total += t.price || 0;
      }
    }

    // 4. Process payment
    let paymentResult = { success: true, provider: 'SIMULATED', details: { message: 'simulated' } };
    if ((PAYMENT_MODE || process.env.PAYMENT_MODE || 'SIMULATED').toUpperCase() === 'STRIPE') {
      if (!stripe) throw new Error('Stripe not configured (STRIPE_SECRET_KEY missing)');
      // If client provided paymentMethod id we confirm PaymentIntent
      const pm = body.paymentMethod || null;
      const amountCents = Math.round(total * 100);
      try {
        const pi = await stripe.paymentIntents.create({
          amount: amountCents,
          currency: 'usd',
          payment_method: pm || undefined,
          confirm: !!pm
        });
        paymentResult = { success: ['succeeded','requires_capture'].includes(pi.status), provider: 'STRIPE', details: pi };
        if (!paymentResult.success) {
          throw new Error('Stripe payment not successful: ' + pi.status);
        }
      } catch (err) {
        // rollback seat reservations and ticketType decrements
        if (reservedTicketIds.length) await Ticket.updateMany({ _id: { $in: reservedTicketIds } }, { $set: { isBooked: false } });
        for (const dec of decrementedTicketTypes) {
          await TicketType.findByIdAndUpdate(dec.ttId, { $inc: { quantity: dec.qty } });
        }
        return res.status(400).json({ error: 'Payment failed', details: err.message });
      }
    } else {
      // SIMULATED mode (default)
      if (total <= 0) {
        // no charge - allow
        paymentResult = { success: true, provider: 'SIMULATED', details: { message: 'no-cost booking' } };
      } else {
        paymentResult = { success: true, provider: 'SIMULATED', details: { message: 'simulated success' } };
      }
    }

    // 5. All good => create Booking (CONFIRMED)
    const booking = await Booking.create({
      event: eventId,
      items,
      tickets: reservedTicketIds,
      customerName: body.customerName,
      customerEmail: body.customerEmail,
      status: 'CONFIRMED',
      totalAmount: total,
      paymentProvider: paymentResult.provider,
      paymentDetails: paymentResult.details
    });

    // 6. Invalidate cache
    try { await redisConnect(); await redisClient.del('events:list'); } catch (e) { /* ignore */ }

    // 7. Return booking info
    const populated = await Booking.findById(booking._id).populate('items.ticketType').populate('tickets').lean();
    return res.status(201).json(populated);

  } catch (err) {
    // Last-chance rollback: if something thrown unexpectedly, free seats and restore quantities
    try {
      if (reservedTicketIds.length) await Ticket.updateMany({ _id: { $in: reservedTicketIds } }, { $set: { isBooked: false } });
      for (const dec of decrementedTicketTypes) {
        await TicketType.findByIdAndUpdate(dec.ttId, { $inc: { quantity: dec.qty } });
      }
    } catch (e) {
      console.error('Rollback failed', e);
    }
    next(err);
  }
};

export const getBooking = async (req, res, next) => {
  try {
    const b = await Booking.findById(req.params.bookingId).populate('items.ticketType').populate('tickets').lean();
    if (!b) return res.status(404).json({ error: 'Booking not found' });
    res.json(b);
  } catch (err) {
    next(err);
  }
};

export const cancelBooking = async (req, res, next) => {
  try {
    const id = req.params.bookingId;
    const booking = await Booking.findById(id);
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.status !== 'CONFIRMED') return res.status(400).json({ error: 'Only confirmed bookings can be cancelled' });

    // free tickets (seats)
    if (booking.tickets && booking.tickets.length) {
      await Ticket.updateMany({ _id: { $in: booking.tickets } }, { $set: { isBooked: false } });
    }

    // restore ticketType quantities
    if (booking.items && booking.items.length) {
      for (const it of booking.items) {
        if (it.ticketType && it.quantity) {
          await TicketType.findByIdAndUpdate(it.ticketType, { $inc: { quantity: it.quantity } });
        }
      }
    }

    booking.status = 'CANCELLED';
    await booking.save();
    try { await redisConnect(); await redisClient.del('events:list'); } catch (e) {}
    res.json({ message: 'cancelled', bookingId: booking._id });
  } catch (err) {
    next(err);
  }
};
