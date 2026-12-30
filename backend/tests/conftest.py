import os

os.environ["REDLINEDESK_TESTS"] = "1"  # Importing app.main must not open the real database
