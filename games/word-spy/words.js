// Word Spy word lists. Each category needs at least 8 words (the Spy's guess shows 8 choices).
// Words within a category should be related enough that clues overlap, so the Spy can bluff.

export const CATEGORIES = {
  food: {
    label: 'Food',
    words: [
      'Pizza', 'Sushi', 'Pancakes', 'Curry', 'Burger', 'Lasagne', 'Tacos', 'Porridge', 'Omelette', 'Spaghetti',
      'Fish and chips', 'Toast', 'Salad', 'Soup', 'Sandwich', 'Ice cream', 'Doughnut', 'Popcorn', 'Cheesecake', 'Noodles',
    ],
  },
  animals: {
    label: 'Animals',
    words: [
      'Elephant', 'Penguin', 'Giraffe', 'Kangaroo', 'Octopus', 'Owl', 'Shark', 'Tiger', 'Hedgehog', 'Camel',
      'Dolphin', 'Spider', 'Parrot', 'Frog', 'Horse', 'Bat', 'Crocodile', 'Squirrel', 'Bee', 'Panda',
    ],
  },
  places: {
    label: 'Places',
    words: [
      'Beach', 'Hospital', 'Airport', 'Library', 'Cinema', 'School', 'Supermarket', 'Zoo', 'Museum', 'Castle',
      'Gym', 'Church', 'Farm', 'Prison', 'Restaurant', 'Swimming pool', 'Train station', 'Theme park', 'Desert', 'Space station',
    ],
  },
  jobs: {
    label: 'Jobs',
    words: [
      'Doctor', 'Teacher', 'Pilot', 'Chef', 'Firefighter', 'Farmer', 'Dentist', 'Plumber', 'Astronaut', 'Police officer',
      'Hairdresser', 'Lifeguard', 'Builder', 'Vet', 'Waiter', 'Judge', 'Postman', 'Magician', 'Scientist', 'Taxi driver',
    ],
  },
  sport: {
    label: 'Sport & games',
    words: [
      'Football', 'Tennis', 'Golf', 'Boxing', 'Skiing', 'Swimming', 'Chess', 'Darts', 'Snooker', 'Cycling',
      'Basketball', 'Rugby', 'Cricket', 'Surfing', 'Bowling', 'Karate', 'Archery', 'Ice skating', 'Rowing', 'Poker',
    ],
  },
  home: {
    label: 'Around the house',
    words: [
      'Toaster', 'Sofa', 'Bath', 'Fridge', 'Lamp', 'Mirror', 'Pillow', 'Kettle', 'Washing machine', 'Television',
      'Toothbrush', 'Curtains', 'Vacuum cleaner', 'Clock', 'Bin', 'Umbrella', 'Candle', 'Doorbell', 'Wardrobe', 'Radiator',
    ],
  },
  transport: {
    label: 'Transport',
    words: [
      'Bicycle', 'Helicopter', 'Submarine', 'Tractor', 'Bus', 'Canoe', 'Motorbike', 'Rocket', 'Taxi', 'Train',
      'Hot air balloon', 'Skateboard', 'Ferry', 'Ambulance', 'Tram', 'Scooter', 'Yacht', 'Lorry', 'Cable car', 'Horse and cart',
    ],
  },
  nature: {
    label: 'Nature & weather',
    words: [
      'Volcano', 'Rainbow', 'Thunderstorm', 'Waterfall', 'Glacier', 'Tornado', 'Island', 'Cave', 'Forest', 'Snow',
      'Fog', 'Earthquake', 'River', 'Mountain', 'Sunset', 'Moon', 'Lightning', 'Jungle', 'Fossil', 'Tide',
    ],
  },
};
