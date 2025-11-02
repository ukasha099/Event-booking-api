import express from 'express';
import { createBooking, getBooking, cancelBooking } from '../controllers/bookingController.js';

const router = express.Router();

// Note: eventId in path makes it clear which event is being booked
router.post('/:eventId/book', createBooking);
router.get('/:bookingId', getBooking);
router.post('/:bookingId/cancel', cancelBooking);

export default router;
