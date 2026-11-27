<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fueling_products', function (Blueprint $table) {
            $table->id();
            $table->foreignId('fueling_plan_id')->constrained()->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('product_type', 24)->default('other');
            $table->decimal('carbohydrate_grams_per_serving', 7, 2)->nullable();
            $table->unsignedSmallInteger('fluid_ml_per_serving')->nullable();
            $table->string('serving_unit', 40)->default('serving');
            $table->unsignedInteger('sequence')->default(0);
            $table->timestamps();

            $table->index(['fueling_plan_id', 'sequence']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fueling_products');
    }
};
