import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import convertRoutes from './routes/convert.js';
import { createClient } from "@supabase/supabase-js"

dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware (only declare once)
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(join(__dirname, 'uploads')));

// Supabase routes
app.post('/api/create-user', async (req, res) => {
  const { uid, email } = req.body

  console.log("=== CREATE USER REQUEST ===")
  console.log("UID:", uid)
  console.log("Email:", email)

  if (!uid || !email) {
    return res.status(400).json({ error: "UID and email are required" })
  }

  try {
    // Check if user already exists
    const { data: existingUsers, error: checkError } = await supabase
      .from("users")
      .select("*")
      .eq("id", uid)

    if (checkError) {
      console.error("❌ Check user error:", checkError)
      throw checkError
    }

    if (existingUsers && existingUsers.length > 0) {
      //console.log("✅ User already exists, returning existing user")
      return res.json({ success: true, message: "User already exists", user: existingUsers[0] })
    }

    // Insert new user
    console.log("Attempting to insert new user...")
    const { data: insertedData, error: insertError } = await supabase
      .from("users")
      .insert({
        id: uid,
        email: email,
        plan: "free",
        credits: 50
      })
      .select()

    if (insertError) {
      // If duplicate key error, fetch the existing user instead
      if (insertError.code === '23505') {
        console.log("⚠️ Duplicate key error, fetching existing user...")
        const { data: existingUser } = await supabase
          .from("users")
          .select("*")
          .eq("id", uid)
          .limit(1)
        
        if (existingUser && existingUser.length > 0) {
          return res.json({ success: true, message: "User already exists", user: existingUser[0] })
        }
      }
      
      console.error("❌ Insert user error:", insertError)
      throw insertError
    }

    console.log("✅ User created successfully:", insertedData)

    res.json({ success: true, user: insertedData[0] })
  } catch (err) {
    console.error("❌ Create user error:", err.message)
    res.status(500).json({ error: err.message })
  }
})

// NEW: Get user data endpoint
app.get('/api/user/:uid', async (req, res) => {
  const { uid } = req.params

  try {
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", uid)
    
    if (error) {
      console.error("Supabase error:", error)
      throw error
    }

    // Check if user exists in the returned array
    if (!data || data.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }

    res.json(data[0])
  } catch (err) {
    console.error("Get user error:", err)
    res.status(500).json({ error: err.message })
  }
})

app.post('/api/use-service', async (req, res) => {
  const { uid } = req.body

  try {
    const { data, error } = await supabase
      .from("users")
      .select("credits, plan")
      .eq("id", uid)

    if (error) {
      console.error("Query user error:", error)
      throw error
    }

    if (!data || data.length === 0) {
      return res.status(404).json({ error: "User not found" })
    }

    const user = data[0]

    if (user.plan === "free" && user.credits < 10) {
       // return res.status(403).json({ error: "Not enough credits. You need at least 10 credits to convert a video." })
    }

    let remainingCredits = user.credits

    if (user.plan === "free") {
      remainingCredits = user.credits - 10

      const { error: updateError } = await supabase
        .from("users")
        .update({ credits: remainingCredits })
        .eq("id", uid)

      if (updateError) {
        console.error("Update credits error:", updateError)
        throw updateError
      }
    }

    res.json({ success: true, credits: remainingCredits })
  } catch (err) {
    console.error("Use service error:", err)
    res.status(500).json({ error: err.message })
  }
})

// Conversion routes
app.use('/api/convert', convertRoutes);

// Health check
app.get('/', (req, res) => {
  res.json({ message: 'YouTube to Shorts API', status: 'running' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});