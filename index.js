
const matchProduct = require('./banglish');
const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config();
const app = express();
const port = process.env.PORT || 3000;




const { initializeApp, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString("utf8");
const serviceAccount = JSON.parse(decodedKey);
initializeApp({
    credential: cert(serviceAccount),
});



app.use(express.json());
app.use(cors());

//middle 2
const verifyFBToken = async (req, res, next) => {
  const token = req.headers.authorization;

  if (!token) {
    return res.status(401).send({ message: 'unauthorize access' })
  }

  try {

    const tokenId = token.split(' ')[1]
    const decoded = await getAuth().verifyIdToken(tokenId);
    console.log('decoded in token', decoded)

    req.decodedEmail = decoded.email
    next()
  }
  catch (err) {
    return res.status(401).send({ message: 'unauthorize access' })

  }

}


// MongoDB connection
const client = new MongoClient(
  `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@simple-curd-server.rjfvned.mongodb.net/`
);

async function connectToMongoDB() {
  try {
    await client.connect();
    const db = client.db("WeBuy")
    const productCollection = db.collection('products')
    const userCollection = db.collection('users')
    const oderCollection = db.collection('orders')
    
    //verify by role
        const verifyAdmin = async (req, res, next) => {
            const email = req.decodedEmail;
            
            const query = { email }
            const user  = await userCollection.findOne(query)

            if(!user || user.role !=='admin'){
                return res.status(403).send({message:'forbidden access'});
            }
            next()
        }
    // product
    app.post("/product",verifyFBToken, verifyAdmin, async (req, res) => {
      const product = req.body;

      const result = await productCollection.insertOne(product);

      res.send(result);
    });


    // Get all products 
app.get('/products', async (req, res) => {
  const searchText = String(req.query.searchText || '').trim().slice(0, 50);

  let result = await productCollection.find().sort({ createdAt: -1 }).toArray();
  if (searchText) {
    result = result.filter((product) => matchProduct(product, searchText));
  }
  res.send(result);
});


    app.delete('/products/:id',verifyFBToken, verifyAdmin, async (req, res) => {
      const id = req.params.id
      const query = { _id: new ObjectId(id) }
      const result = await productCollection.deleteOne(query);
      res.send(result)
    })


    app.get('/products/:id', async (req, res) => {
      const id = req.params.id;

      const product = await productCollection.findOne({
        _id: new ObjectId(id)
      });

      res.send(product);
    });


app.patch('/products/:id', verifyFBToken, verifyAdmin, async (req, res) => {
  const { name, categories, variants } = req.body;

  if (!ObjectId.isValid(req.params.id) || !name || !Array.isArray(variants) || variants.length === 0) {
    return res.status(400).send({ message: 'Invalid product data' });
  }

  const result = await productCollection.updateOne(
    { _id: new ObjectId(req.params.id) },
    { $set: { name, categories, variants, updatedAt: new Date() } }
  );

  res.send(result);
});


    //detail product
    app.get("/products/:id", async (req, res) => {
      const id = req.params.id;

      const product = await productCollection.findOne({
        _id: new ObjectId(id)
      });

      res.send(product);
    });


    //users

    app.post('/users', async (req, res) => {
      const user = req.body;
      user.role = 'user';
      user.createdAt = new Date()

      const email = user.email
      const userExist = await userCollection.findOne({ email })
      if (userExist) {
        return res.send({ message: 'user exist' })
      }

      const result = await userCollection.insertOne(user);
      res.send(result)
    })




    app.get("/users/:email/role", verifyFBToken, async (req, res) => {
      const email = req.params.email;

      if (email !== req.decodedEmail) {
        return res.status(403).send({ message: "forbidden access" });
      }
      const user = await userCollection.findOne({ email });
      res.send({ role: user?.role || "user" });
    });

    app.get('/users', verifyFBToken, verifyAdmin,async (req, res) => {
                const searchText = req.query.searchText;

      const query = {}
 if (searchText) {
            
               query.$or =[
                {displayName:{$regex: searchText, $options: 'i' }},
                
                {email:{$regex: searchText, $options: 'i' }},
               ]
            }
      const cursor = userCollection.find(query).sort({createdAt:-1})
      const result = await cursor.toArray()
      res.send(result)
    })
    //role update by user-management

    app.patch('/users/:id/role',verifyFBToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const roleInfo = req.body;
      const query = { _id: new ObjectId(id) }
      const updateDoc = {
        $set: {
          role: roleInfo.role
        }
      }
      const result = await userCollection.updateOne(query, updateDoc)
      res.send(result);
    })


    app.get('/users/:email/role', async (req, res) => {
      const email = req.params.email;
      const query = { email }
      const user = await userCollection.findOne(query);

      res.send({ role: user?.role || 'user' })

    })

//orders

// 1. save order
app.post('/orders', verifyFBToken, async (req, res) => {
  try {
    const { _id, ...order } = req.body;
    const result = await oderCollection.insertOne({
      ...order,
      userEmail: req.decodedEmail, // from token, not client
      status: 'pending',
      createdAt: new Date(),
    });
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not place order' });
  }
});

// 2. all orders, admin only
app.get('/orders', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const result = await oderCollection.find().sort({ createdAt: -1 }).toArray();
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load orders' });
  }
});

// customer's own order list (MyOrders.jsx)
app.get('/my-orders', verifyFBToken, async (req, res) => {
  try {
    const result = await oderCollection
      .find({ userEmail: req.decodedEmail })
      .sort({ createdAt: -1 })
      .toArray();
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load orders' });
  }
});


//cancel req

app.patch('/orders/:id/cancel-request', verifyFBToken, async (req, res) => {
  const id = req.params.id;
  const filter = { _id: new ObjectId(id), userEmail: req.decodedEmail };

  const order = await oderCollection.findOne(filter);
  if (!order) {
    return res.status(404).send({ message: 'Order not found' });
  }

  const allowedStatuses = ['pending', 'ordered', 'under review', 'under_review'];
  if (!allowedStatuses.includes(order.status)) {
    return res.status(400).send({
      message: `Cannot request cancellation when status is "${order.status}"`,
    });
  }

  const updateDoc = {
    $set: {
      status: 'cancel_requested',
      cancelReason: req.body?.reason || 'Requested by customer',
      cancelRequestedAt: new Date(),
    },
  };

  const result = await oderCollection.updateOne(filter, updateDoc);
  res.send(result);
});



//
// admin update order status
app.patch('/orders/:id/status', verifyFBToken, verifyAdmin, async (req, res) => {
  const id = req.params.id;
  const { status } = req.body;
  const updateDoc = {
    $set: {
      status,
      ...(status === 'cancelled' ? { cancelledAt: new Date() } : {}),
    },
  };

  const result = await oderCollection.updateOne({ _id: new ObjectId(id) }, updateDoc);
  res.send(result);
});


//pipeline

// paste above `return client;`
app.get('/admin/stats', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { from, to } = req.query; // YYYY-MM-DD, Bangladesh time
    const range = {};
    if (from) range.$gte = new Date(`${from}T00:00:00+06:00`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999+06:00`);
    if (Object.values(range).some((d) => isNaN(d))) {
      return res.status(400).send({ message: 'Invalid date' });
    }
    const match = from || to ? { createdAt: range } : {};

    const [byStatus, daily, totalProducts] = await Promise.all([
      oderCollection.aggregate([
        { $match: match },
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$subtotal' } } },
      ]).toArray(),
      oderCollection.aggregate([
        { $match: { ...match, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: { $toDate: '$createdAt' }, timezone: 'Asia/Dhaka' } },
            revenue: { $sum: '$subtotal' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).toArray(),
      productCollection.countDocuments(),
    ]);

    const count = (...list) =>
      byStatus.filter((s) => list.includes(s._id)).reduce((sum, s) => sum + s.count, 0);

    res.send({
      totalProducts,
      confirmed: count('confirmed', 'on the way', 'delivered'),
      cancelled: count('cancelled'),
      pending: count('pending'),
      revenue: byStatus.filter((s) => s._id !== 'cancelled').reduce((sum, s) => sum + s.amount, 0),
      daily: daily.map((d) => ({ date: d._id, revenue: d.revenue, orders: d.orders })),
    });
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load stats' });
  }
});










    return client;
  } catch (err) {
    console.error("MongoDB connection error:", err);
    throw err;
  }
}

async function disconnectFromMongoDB() {
  await client.close();
}

// Default route
app.get('/', (req, res) => {
  res.send('Hello webuy!');
});

// Start server after connecting to MongoDB
const startServer = async () => {
  try {
    await connectToMongoDB();

    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
  }
};

startServer();
