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
