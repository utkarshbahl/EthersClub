# Restaurant management setup

The restaurant portal uses the `restaurant-management` Edge Function for all reads and writes. Restaurant and menu tables have row-level security enabled and are only accessed through that authenticated function.

After pulling these changes, apply the database migration and deploy the function:

```sh
supabase db push --remote
supabase functions deploy restaurant-management
```

The function uses the Supabase-provided service role and anon keys. Configure the `ADMIN_USER_IDS` function secret with the platform administrator's Supabase Auth user ID; it is also used by the existing `admin-users` function. Managers must already have an EthersClub account. A platform admin can create a restaurant and assign a manager by that account's email in `admin.html`.
