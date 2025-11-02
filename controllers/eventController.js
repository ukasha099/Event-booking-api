import Event from '../models/Event.js';
import TicketType from '../models/TicketType.js';
import Ticket from '../models/Ticket.js';
import redisClient, { redisConnect } from '../config/redis.js';

const EVENTS_KEY = 'events:list';
const TTL = parseInt(process.env.EVENTS_CACHE_TTL || '30', 10);

async function invalidateEventsCache() {
  try {
    await redisClient.del(EVENTS_KEY);
  } catch (e) {
    console.warn('Failed to invalidate cache', e.message);
  }
}

export const createEvent = async (req, res, next) => {
  try {
    const payload = req.body;
    // basic validation
    if (!payload.title || !payload.startTime || !payload.capacity) {
      return res.status(400).json({ error: 'title, startTime and capacity are required' });
    }

    const ev = await Event.create({
      title: payload.title,
      description: payload.description,
      startTime: payload.startTime,
      endTime: payload.endTime,
      location: payload.location,
      capacity: payload.capacity,
      usesSeats: !!payload.usesSeats
    });

    // create ticket types (if provided) and optionally generate tickets/seats
    if (Array.isArray(payload.ticketTypes)) {
      for (const tt of payload.ticketTypes) {
        const created = await TicketType.create({
          event: ev._id,
          name: tt.name,
          price: tt.price,
          quantity: tt.quantity
        });

        // If event uses seats and seats array provided, we won't auto-create tickets from ticketType here.
        // Instead if seats array provided globally, use that below.
      }
    }

    // If 'seats' array provided (seat labels), create Ticket docs for each seat using the first matching ticket type price
    if (ev.usesSeats && Array.isArray(payload.seats) && payload.seats.length > 0) {
      // choose ticket type pricing fallback: if multiple ticketTypes exist you should provide seat->ticketType mapping.
      const ticketTypes = await TicketType.find({ event: ev._id });
      const defaultType = ticketTypes[0] || null;
      for (const s of payload.seats) {
        await Ticket.create({
          event: ev._id,
          ticketType: defaultType ? defaultType._id : undefined,
          seatLabel: s.seatLabel,
          price: defaultType ? defaultType.price : (payload.defaultSeatPrice || 0)
        });
      }
    } else if (!ev.usesSeats) {
      // Non-seat events: optionally pre-create "generic" tickets up to capacity based on ticket types' quantities
      const ticketTypes = await TicketType.find({ event: ev._id });
      for (const tt of ticketTypes) {
        // create 'quantity' number of ticket docs with no seatLabel (optional, for inventory)
        for (let i = 0; i < tt.quantity; i++) {
          await Ticket.create({
            event: ev._id,
            ticketType: tt._id,
            price: tt.price
          });
        }
      }
    }

    await invalidateEventsCache();
    const full = await Event.findById(ev._id).lean();
    return res.status(201).json(full);
  } catch (err) {
    next(err);
  }
};

export const listEvents = async (req, res, next) => {
  try {
    // ensure redis client connected
    try { await redisConnect(); } catch (e) {}

    const cached = await redisClient.get(EVENTS_KEY);
    if (cached) {
      return res.json(JSON.parse(cached));
    }

    const events = await Event.find().lean();
    // include ticket types and simple availability counts
    const out = await Promise.all(events.map(async (ev) => {
      const types = await TicketType.find({ event: ev._id }).lean();
      // calculate available tickets by summing ticket docs not booked
      const totalTickets = await Ticket.countDocuments({ event: ev._id });
      const booked = await Ticket.countDocuments({ event: ev._id, isBooked: true });
      return {
        ...ev,
        ticketTypes: types,
        totalTickets,
        booked,
        available: totalTickets - booked
      };
    }));

    await redisClient.set(EVENTS_KEY, JSON.stringify(out), { EX: TTL });
    res.json(out);
  } catch (err) {
    next(err);
  }
};

export const getEvent = async (req, res, next) => {
  try {
    const ev = await Event.findById(req.params.id).lean();
    if (!ev) return res.status(404).json({ error: 'Event not found' });
    const ticketTypes = await TicketType.find({ event: ev._id }).lean();
    const tickets = await Ticket.find({ event: ev._id }).lean();
    res.json({ ...ev, ticketTypes, tickets });
  } catch (err) {
    next(err);
  }
};

export const updateEvent = async (req, res, next) => {
  try {
    const updated = await Event.findByIdAndUpdate(req.params.id, req.body, { new: true });
    await invalidateEventsCache();
    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deleteEvent = async (req, res, next) => {
  try {
    // remove event and related TicketType, Ticket, Booking documents (cascade)
    const evId = req.params.id;
    await TicketType.deleteMany({ event: evId });
    await Ticket.deleteMany({ event: evId });
    // Bookings reference event; keep or remove depending on business logic. We'll remove bookings for simplicity.
    const Booking = (await import('../models/Booking.js')).default;
    await Booking.deleteMany({ event: evId });

    await Event.findByIdAndDelete(evId);
    await invalidateEventsCache();
    res.status(204).send();
  } catch (err) {
    next(err);
  }
};
