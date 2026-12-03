# Restaurant ordering backend setup

Customer, manager, and restaurant-admin requests use the authenticated
`restaurant-management` Edge Function. Platform account administration uses
`admin-users`. Database tables have row-level security enabled; privileged
reads and writes go through the functions using the service role.

## Database setup

For Supabase SQL Editor, run only [`setup_all.sql`](./setup_all.sql). It is the
single, idempotent SQL script for the complete database: restaurant and menu
data, customer favorites, collaborative orders, indexes, triggers, permissions,
food preferences, menu dietary/allergen/serving metadata, and transactional
order functions. Do not paste the versioned migration files individually into
the SQL Editor.

For a migration-aware CLI deployment, apply the versioned migrations instead:

```sh
supabase db push --remote
```

The files in `migrations/` keep CLI migration history and should be updated
alongside `setup_all.sql`; do not delete them.

## Edge Functions

Deploy the backend functions separately; SQL cannot deploy Edge Function code or
call Supabase Auth's admin API:

```sh
supabase functions deploy restaurant-management
supabase functions deploy admin-users
```

The restaurant function implements customer menus and favorites, one-tap
reordering, atomic shared-cart creation, stock-aware checkout, order tracking,
restaurant management, order status transitions, and the Collaborative Feast
Planner. The planner combines each shared-cart member's saved food needs with
restaurant-declared menu tags, serving sizes, live availability, the current
cart, and a total budget for groups of up to 25 people. It proposes a
stock-limited bundle and adds it to the shared cart in one budget-checked
transaction. Food tags are restaurant-provided and do not guarantee protection
from cross-contamination.
Reorders use current menu prices and availability and remain editable until
submitted. Canceled orders return their items to stock. Customers who placed an
order can cancel it before the restaurant accepts it.

Configure the `ADMIN_USER_IDS` function secret with the platform administrator's
Supabase Auth user ID; both functions use it to authorize platform-admin
operations. Managers must already have an EthersClub account. A platform admin
can create a restaurant and assign a manager by that account's email at `/admin`.
Checkout collects delivery address, contact phone, and notes; it does not
process payments.
