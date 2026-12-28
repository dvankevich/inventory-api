# Inventory

Tracks the stock of a small shop's warehouse and the people who work with it.

## Language

**Employee**:
A person who works in the warehouse and signs in to the system under their own username. An employee is never deleted, only deactivated.
_Avoid_: User, worker, account

**Role**:
What an employee is allowed to do. Every employee has exactly one role: storekeeper or administrator.
_Avoid_: Permission, group

**Storekeeper**:
The role of an employee who does the day-to-day warehouse work.
_Avoid_: Warehouseman, clerk, operator

**Administrator**:
The role of an employee who can do everything a storekeeper can and also manages employees. There is always at least one active administrator.
_Avoid_: Superuser, manager, owner

**Initial administrator**:
The administrator who exists before any other employee and is not added by another administrator.
_Avoid_: Root, default user

**Deactivated employee**:
An employee who can no longer sign in but whose record is kept. An administrator can reactivate them.
_Avoid_: Deleted, blocked, archived

**Session**:
A period during which one employee stays signed in on one client. An employee can have several sessions at once.
_Avoid_: Login, token

**Integration**:
An external system that works with the inventory on its own behalf. An integration is not an employee.
_Avoid_: Bot, service account, technical user

**Product**:
A kind of goods the warehouse keeps, identified by its SKU and counted in one unit of measure. A product is never deleted, only deactivated.
_Avoid_: Item, article, good

**SKU**:
The code the shop gives a product to tell it from all others. No two products share a SKU, even in different letter case.
_Avoid_: Article number, product code, barcode

**Unit of measure**:
What a product's quantity is counted in: piece, kilogram, litre or metre.
_Avoid_: Measure, dimension

**Movement**:
A record that a quantity of one product entered or left the warehouse, made by one employee. Every movement is either a receipt or an issue, and it is never changed or deleted; a mistake is corrected by an opposite movement.
_Avoid_: Transaction, operation, document

**Receipt**:
A movement that brings a product into the warehouse.
_Avoid_: Delivery, arrival, income

**Issue**:
A movement that takes a product out of the warehouse for any reason, such as sale, damage or loss. Not to be confused with a GitHub issue.
_Avoid_: Write-off, shipment, expense

**Stock**:
The quantity of a product in the warehouse now: all its receipts minus all its issues. It is never negative.
_Avoid_: Balance, inventory, remainder

**Deactivated product**:
A product the warehouse no longer works with but whose record and movements are kept. It has no stock and no new movements until it is reactivated.
_Avoid_: Deleted, archived, discontinued
