# Restaurant management setup

The restaurant portal uses the `restaurant-management` Edge Function for all reads and writes. Restaurant and menu tables have row-level security enabled and are only accessed through that authenticated function.

After pulling these changes, apply the database migration and deploy the function:

```sh
supabase db push --remote
supabase functions deploy restaurant-management
```

The migration creates the shared-cart and order-tracking tables and the database
functions used to update carts and place orders. Customers can invite collaborators
with a private link; restaurant managers can review orders and update their status.
Checkout sends the delivery address, contact phone, and notes to the restaurant; it
does not process payments.

The function uses the Supabase-provided service role and anon keys. Configure the `ADMIN_USER_IDS` function secret with the platform administrator's Supabase Auth user ID; it is also used by the existing `admin-users` function. Managers must already have an EthersClub account. A platform admin can create a restaurant and assign a manager by that account's email at `/admin`.
