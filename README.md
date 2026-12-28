# Everlume HRMS Application

Employee self-service portal. This first step covers Employee Login, Dashboard employee information, and Request profile update.

## Stack

- Frontend: Angular
- Backend: Python Flask
- Database: MySQL 8 (MySQL Workbench)

## Demo login

- Official email: `aditi.sharma@everlume.example`
- Password: `Everlume@123`

## Setup

1. Start MySQL 8 from MySQL Workbench or Windows Services (`MySQL80`).
2. Put your MySQL host, port `3306`, user, and password in `backend/.env`.
3. Create the schema and seed data. You can run `database/schema.sql` in MySQL Workbench, then run `python init_db.py` to insert the demo employee.

```powershell
cd backend
python -m pip install -r requirements.txt
python init_db.py
python app.py
```

You can also open `database/schema.sql` in MySQL Workbench and run it, then run `python init_db.py` to seed the demo employee.

4. In a second terminal:

```powershell
cd frontend
npm start
```

Open `http://localhost:4200`.

Page arrows sit at the top right and move through Login, Dashboard, Request profile update, and the remaining employee tabs.

## System rules in this step

- Passwords are hashed. They are never stored or emailed in plain text.
- Sessions end on expiry or sign-out.
- Employees can view only their own profile.
- Profile update requests go to HR. The verified record stays unchanged until approval.
