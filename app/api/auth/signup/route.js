import { NextResponse } from "next/server";
import { registerUser } from "@/lib/db";

export async function POST(req) {
  try {
    const { name, email, password } = await req.json();

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email, and password are required fields." },
        { status: 400 }
      );
    }

    const user = await registerUser({ name, email, password });

    const res = NextResponse.json({
      success: true,
      message: "Account created successfully!",
      user
    }, { status: 201 });
    if (user?.userId) {
      res.cookies.set("postfly_uid", user.userId, {
        path: "/",
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30
      });
    }
    return res;

  } catch (error) {
    console.error("Signup Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create account. Please try again." },
      { status: 400 }
    );
  }
}
