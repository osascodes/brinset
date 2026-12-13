import { z } from "zod";

export const customerSchema = z.object({
  name: z.string().min(2, "Name is required"),
  phone: z.string().min(10, "Enter a valid phone number"),
});

export const customerEditSchema = customerSchema.extend({
  phone: z.string().refine((value) => {
    const phone = value.trim();
    return phone.length === 0 || phone.length >= 10;
  }, "Enter a valid phone number"),
});
