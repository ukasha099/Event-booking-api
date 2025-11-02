# Event Booking & Ticketing API (Express + MongoDB + Redis)

Features:
- Event CRUD (time/date/location)
- Ticket types + ticket generation (optional seat maps)
- Booking with optional seat selection
- Payments: SIMULATED (default) and STRIPE (configure STRIPE_SECRET_KEY)
- Redis caching for GET /api/events

Run:
1. Copy .env.example -> .env and set variables
2. Ensure MongoDB and Redis are running locally
3. Install:
   npm install
4. Dev:
   npm run dev
5. Endpoints:
   GET  /api/events
   POST /api/events             (create event; supports ticketTypes and seats arrays)
   POST /api/bookings/:eventId/book   (body supports seatIds or items list)
   GET  /api/bookings/:bookingId
   POST /api/bookings/:bookingId/cancel
