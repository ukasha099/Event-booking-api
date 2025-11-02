// routes/paymentRoutes.js
import express from 'express';
import { createPaymentIntent } from '../controllers/bookingController.js'; // Use the new function we added earlier

const router = express.Router();

/**
 * @route POST /api/payments/create-payment-intent
 * @desc  Create a PaymentIntent for Stripe checkout
 * @body  { amount, currency, customerEmail }
 */
router.post('/create-payment-intent', createPaymentIntent);

export default router;
