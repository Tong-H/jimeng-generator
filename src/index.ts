import express, { Request, Response } from "express"
import { JimengImageGenerator, ImageGenerationOptions, generatePhase } from "./app"

const app = express()
const PORT = process.env.PORT || 3009

// Middleware
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// Request logging middleware
app.use((req: Request, res: Response, next) => {
	console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`)
	next()
})

// Shared generator instance
const generator = new JimengImageGenerator()
let isInitialized = false

// Initialize generator on server start
async function initializeGenerator() {
	if (!isInitialized) {
		try {
			await generator.initialize({ headless: false })
			isInitialized = true
			console.log("Generator initialized successfully")
		} catch (error: any) {
			console.error(" Failed to initialize generator:", error.message)
		}
	}
}

// Check login status
app.get("/status", async (req: Request, res: Response) => {
	try {
		if (!isInitialized) {
			await initializeGenerator()
		}

		if (!generator.page) {
			return res.status(503).json({
				error: "Generator not initialized",
				message: "Browser page not available",
			})
		}

		const isLogin = await generator.checkLogin()

		res.json({
			login: isLogin,
		})
	} catch (error: any) {
		res.status(500).json({
			error: "Failed to check status",
			message: error.message,
		})
	}
})
app.get("/commonConfig", async (req: Request, res: Response) => {
	try {
		if (!isInitialized) {
			await initializeGenerator()
		}
		const commonConfig = await generator.getCommonConfig()
		res.json({
			commonConfig,
		})
	} catch (error: any) {
		res.status(500).json({
			error: "Failed to get common config",
			message: error.message,
		})
	}
})
let task: {
	phase: generatePhase
	progress: string
	message: string
	path: string[]
} = {
	phase: "idle",
	progress: `0/0`,
	path: [],
	message: "",
}
app.get("/progress", async (req: Request, res: Response) => {
	res.json(task)
})
// Generate images (count × 4 images per call)
app.post("/generate", async (req: Request, res: Response) => {
	try {
		if (!isInitialized) {
			await initializeGenerator()
		}

		const { prompt, model_name, ratio, resolution, imageNumber = 4 }: ImageGenerationOptions & { imageNumber?: number } = req.body

		if (!prompt || typeof prompt !== "string") {
			return res.status(400).json({
				error: "Invalid request",
				message: "Prompt is required and must be a string",
			})
		}

		if (!Number.isInteger(imageNumber) || imageNumber < 1) {
			return res.status(400).json({
				error: "Invalid request",
				message: "imageNumber must be a positive integer",
			})
		}

		if (!generator.page) {
			return res.status(503).json({
				error: "Generator not ready",
				message: "Browser page not available",
			})
		}

		// Check login status first
		if (!(await generator.checkLogin())) {
			return res.status(401).json({
				error: "Login required",
				message: "Please login manually in the browser",
			})
		}

		// Increase response timeout for long-running generation
		req.setTimeout(600000) // 10 minutes
		res.setTimeout(600000)

		const callCount = Math.ceil(imageNumber / 4)
		const allPaths: string[] = []
		task = {
			phase: "prompting",
			progress: `0/${imageNumber}`,
			path: [],
			message: `Starting generation for ${imageNumber} images (${callCount} API calls)...`,
		}
		for (let i = 0; i < callCount; i++) {
			try {
				const result = await generator.generateImage({
					prompt,
					model_name,
					ratio,
					resolution,
					callback: (path?: string, phase?: typeof task.phase) => {
						if (path) {
							task.path = [...task.path, path]
							task.progress = `${task.path.length}/${imageNumber}`
						}
						if (phase) {
							task.phase = phase
							switch (phase) {
								case "prompting":
									task.message = `Starting generation for ${imageNumber} images (${callCount} API calls)...`
									break
								case "generating":
									task.message = `Generating images...`
									break
								case "downloading":
									task.message = `Downloading images...`
							}
						}
					},
				})
				if (typeof result === "string") {
					console.error(`Batch ${i + 1} failed: ${result}`)
					// Continue with partial results instead of failing completely
					if (allPaths.length > 0) {
						console.log(`Partial success: got ${allPaths.length} images so far`)
						break
					}
					return res.status(400).json({
						error: "Failed to generate image",
						message: result,
					})
				}
				allPaths.push(...result)
				console.log(`Batch ${i + 1} completed, total images: ${allPaths.length}`)
			} catch (error: any) {
				console.error(`Error in batch ${i + 1}:`, error.message)
				// If we have at least some images, return what we got
				if (allPaths.length > 0) {
					console.log(`Partial generation successful: got ${allPaths.length} images`)
					break
				}
				throw error
			}
		}

		if (allPaths.length === 0) {
			return res.status(500).json({
				error: "Failed to generate any images",
				message: "Generation completed but no images were saved",
			})
		}
		task.phase = "idle"
		task.message = `Generated ${Math.min(allPaths.length, imageNumber)} images successfully`

		res.json({
			success: true,
			imagePath: allPaths.slice(0, imageNumber).join(","),
			totalGenerated: allPaths.length,
			message: `Generated ${Math.min(allPaths.length, imageNumber)} images successfully`,
		})
	} catch (error: any) {
		console.error("Generate error:", error)
		res.status(500).json({
			error: "Failed to generate image",
			message: error.message,
		})
	}
})
// Error handling middleware
app.use((err: Error, req: Request, res: Response, next: any) => {
	console.error("Unhandled error:", err)
	res.status(500).json({
		error: "Internal server error",
		message: err.message,
	})
})

// 404 handler
app.use((req: Request, res: Response) => {
	res.status(404).json({
		error: "Not found",
		message: `Route ${req.method} ${req.path} not found`,
	})
})

// Cleanup function
const cleanup = async () => {
	console.log("\n🛑 Shutting down server...")
	try {
		await generator.close()
		console.log("✅ Cleanup completed")
	} catch (error) {
		console.error("❌ Error during cleanup:", error)
	}
	process.exit(0)
}

// Graceful shutdown handlers
process.on("SIGINT", cleanup)
process.on("SIGTERM", cleanup)
process.on("uncaughtException", async (error) => {
	console.error("❌ Uncaught exception:", error)
	await cleanup()
	process.exit(1)
})

process.on("unhandledRejection", (reason, promise) => {
	console.error("❌ Unhandled rejection at:", promise, "reason:", reason)
})

// Start server
app.listen(PORT, async () => {
	console.log(`🚀 Server running on http://localhost:${PORT}`)
	console.log(`📋 Available endpoints:`)
	console.log(`   GET  /status`)
	console.log(`   POST /generate`)
	await initializeGenerator()
})

export default app
